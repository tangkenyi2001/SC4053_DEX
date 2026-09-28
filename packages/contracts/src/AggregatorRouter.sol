// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title AggregatorRouter
/// @notice Settlement router for the SC4053 Meta-DEX Aggregator. The off-chain backend selects the
///         best provider (fynd / OKX / 1inch / ...) and returns that provider's target contract and
///         pre-built calldata. This router executes that calldata on the user's behalf while
///         enforcing the guarantees the calldata itself cannot: input custody, a hard
///         `minOut` slippage floor, a deadline, reentrancy protection, and a trusted-target
///         allowlist. It performs NO routing logic of its own.
/// @dev    Security model:
///         - `target` and `allowanceTarget` MUST be owner-approved. Without this, a crafted call
///           with `target == someToken` + `transferFrom` calldata could drain other users'
///           standing approvals to this router. The allowlist is the primary defense.
///         - Approvals granted to `allowanceTarget` are reset to zero after the swap.
///         - Output is measured by balance delta and checked against `minOut` (never trust the
///           provider's claimed output).
contract AggregatorRouter is ReentrancyGuard, Ownable, Pausable {
    using SafeERC20 for IERC20;

    /// @dev Sentinel used to represent the native asset (ETH) as a "token".
    address public constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;

    /// @notice Max protocol fee, in basis points (1%). Hard cap enforced in the setter.
    uint16 public constant MAX_FEE_BPS = 100;

    /// @notice Targets (and allowance spenders) the router is allowed to call.
    mapping(address => bool) public approvedTargets;

    uint16 public feeBps;
    address public feeRecipient;

    struct SwapParams {
        address tokenIn;
        uint256 amountIn;
        address tokenOut;
        uint256 minOut;
        address target; // provider contract to execute the swap against
        address allowanceTarget; // spender to approve for tokenIn (often == target)
        bytes callData; // provider-supplied calldata
        uint256 value; // native value to forward to target
        uint256 deadline; // unix timestamp after which the swap reverts
    }

    event TargetApprovalSet(address indexed target, bool approved);
    event FeeUpdated(uint16 feeBps, address indexed feeRecipient);
    event SwapExecuted(
        address indexed user,
        address indexed tokenIn,
        address indexed tokenOut,
        address target,
        uint256 amountIn,
        uint256 amountOut,
        uint256 fee
    );
    event Rescued(address indexed token, address indexed to, uint256 amount);

    error DeadlineExpired();
    error TargetNotApproved(address target);
    error InsufficientOutput(uint256 received, uint256 minOut);
    error InvalidNativeValue();
    error SwapCallFailed(bytes returnData);
    error ZeroAddress();

    constructor(address initialOwner) Ownable(initialOwner) {}

    // --------------------------------------------------------------------- //
    // Admin (access control surface)                                        //
    // --------------------------------------------------------------------- //

    function setTargetApproval(address target, bool approved) external onlyOwner {
        if (target == address(0)) revert ZeroAddress();
        approvedTargets[target] = approved;
        emit TargetApprovalSet(target, approved);
    }

    function setFee(uint16 newFeeBps, address newRecipient) external onlyOwner {
        require(newFeeBps <= MAX_FEE_BPS, "fee too high");
        if (newFeeBps > 0 && newRecipient == address(0)) revert ZeroAddress();
        feeBps = newFeeBps;
        feeRecipient = newRecipient;
        emit FeeUpdated(newFeeBps, newRecipient);
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Recover tokens/ETH accidentally left in the router. Router is not meant to custody
    ///         funds between transactions, so any balance here is stray.
    function rescue(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        if (token == NATIVE) {
            (bool ok,) = to.call{value: amount}("");
            require(ok, "eth rescue failed");
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
        emit Rescued(token, to, amount);
    }

    // --------------------------------------------------------------------- //
    // Core                                                                  //
    // --------------------------------------------------------------------- //

    /// @notice Execute a provider swap with slippage/deadline/target guards.
    /// @return amountOut Net output delivered to the caller (after fee).
    function executeSwap(SwapParams calldata p)
        external
        payable
        nonReentrant
        whenNotPaused
        returns (uint256 amountOut)
    {
        if (block.timestamp > p.deadline) revert DeadlineExpired();
        if (!approvedTargets[p.target]) revert TargetNotApproved(p.target);
        if (p.allowanceTarget != address(0) && !approvedTargets[p.allowanceTarget]) {
            revert TargetNotApproved(p.allowanceTarget);
        }

        // 1. Snapshot balances (before taking custody) so we can measure output and refund dust.
        uint256 tokenInBefore = p.tokenIn == NATIVE ? 0 : _balanceOf(p.tokenIn, address(this));
        uint256 tokenOutBefore = _balanceOf(p.tokenOut, address(this));

        // 2. Take custody of the input.
        _pullInput(p);

        // 3. Execute the provider calldata.
        (bool ok, bytes memory ret) = p.target.call{value: p.value}(p.callData);
        if (!ok) revert SwapCallFailed(ret);

        // 4. Reset any residual approval so the router never leaves standing allowances.
        if (p.tokenIn != NATIVE && p.allowanceTarget != address(0)) {
            IERC20(p.tokenIn).forceApprove(p.allowanceTarget, 0);
        }

        // 5. Refund unspent input (a partial-fill route may not consume all of amountIn).
        if (p.tokenIn != NATIVE) {
            uint256 tokenInNow = _balanceOf(p.tokenIn, address(this));
            if (tokenInNow > tokenInBefore) {
                IERC20(p.tokenIn).safeTransfer(msg.sender, tokenInNow - tokenInBefore);
            }
        }

        // 6. Measure real output and enforce the slippage floor.
        uint256 received = _balanceOf(p.tokenOut, address(this)) - tokenOutBefore;
        if (received < p.minOut) revert InsufficientOutput(received, p.minOut);

        // 7. Take fee and pay the user.
        uint256 fee = (received * feeBps) / 10_000;
        amountOut = received - fee;
        if (fee > 0) _payOut(p.tokenOut, feeRecipient, fee);
        _payOut(p.tokenOut, msg.sender, amountOut);

        emit SwapExecuted(
            msg.sender, p.tokenIn, p.tokenOut, p.target, p.amountIn, amountOut, fee
        );
    }

    // --------------------------------------------------------------------- //
    // Internal helpers                                                      //
    // --------------------------------------------------------------------- //

    function _pullInput(SwapParams calldata p) private {
        if (p.tokenIn == NATIVE) {
            if (msg.value != p.amountIn || p.value > msg.value) revert InvalidNativeValue();
        } else {
            if (msg.value != p.value) revert InvalidNativeValue();
            IERC20(p.tokenIn).safeTransferFrom(msg.sender, address(this), p.amountIn);
            if (p.allowanceTarget != address(0)) {
                IERC20(p.tokenIn).forceApprove(p.allowanceTarget, p.amountIn);
            }
        }
    }

    function _payOut(address token, address to, uint256 amount) private {
        if (amount == 0) return;
        if (token == NATIVE) {
            (bool ok,) = to.call{value: amount}("");
            require(ok, "eth payout failed");
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }

    function _balanceOf(address token, address who) private view returns (uint256) {
        return token == NATIVE ? who.balance : IERC20(token).balanceOf(who);
    }

    /// @dev Accept ETH refunds from target contracts.
    receive() external payable {}
}
