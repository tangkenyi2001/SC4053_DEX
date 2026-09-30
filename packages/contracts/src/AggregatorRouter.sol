// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @title AggregatorRouter
/// @author SC4053 Meta-DEX Aggregator
/// @notice Settlement router for the SC4053 Meta-DEX Aggregator. The off-chain backend selects the
///         best provider (fynd / OKX / 0x / ...) and returns that provider's target contract and
///         pre-built calldata. This router executes that calldata on the user's behalf while
///         enforcing the guarantees the calldata itself cannot: input custody, a hard `minOut`
///         slippage floor measured by balance delta, a deadline, reentrancy protection, approval
///         reset, dust/native refunds, and a trusted-target allowlist. It performs NO routing logic
///         of its own.
/// @dev    Security model:
///         - `target` and `allowanceTarget` MUST be owner-approved. Without this, a crafted call
///           with `target == someToken` + `transferFrom` calldata could drain other users'
///           standing approvals to this router. The allowlist is the primary defense; as
///           defense-in-depth, `executeSwap` also rejects a `target`/`allowanceTarget` that equals
///           the input token, so a mis-allowlisted token can never be abused as the settlement call.
///         - The router never holds standing balances or standing allowances between transactions:
///           `executeSwap` is atomic and `nonReentrant`, the input approval is granted just-in-time
///           and reset to zero afterwards, and every unspent input (ERC20 and native) is refunded.
///         - Output is measured by balance delta and checked against `minOut` (never trust the
///           provider's claimed output).
///         - `owner` is trusted for admin actions (allowlist, fee, pause, rescue). `rescue` can move
///           any balance the router holds; because the router is not designed to custody funds
///           between transactions, that balance is only ever stray dust, and this owner power is an
///           accepted, documented residual risk.
///         - Fee-on-transfer / rebasing INPUT tokens are tolerated (balance-delta accounting refunds
///           the true unspent amount); fee-on-transfer OUTPUT tokens are measured correctly by the
///           router's `minOut` delta, though the amount the caller ultimately receives is set by the
///           token's own transfer behavior.
contract AggregatorRouter is ReentrancyGuard, Ownable2Step, Pausable {
    using SafeERC20 for IERC20;

    /// @notice Sentinel used to represent the native asset (ETH) as a "token".
    address public constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;

    /// @notice Max protocol fee, in basis points (1%). Hard cap enforced in the setter.
    uint16 public constant MAX_FEE_BPS = 100;

    /// @notice Basis-points denominator (100% = 10_000 bps).
    uint256 private constant BPS_DENOMINATOR = 10_000;

    /// @dev Upper bound on revert data copied from a failed target call, to prevent a returndata
    ///      bomb from griefing the caller's gas while still surfacing a debuggable revert reason.
    uint256 private constant MAX_RETURNDATA = 256;

    /// @notice Targets (and allowance spenders) the router is allowed to call.
    mapping(address => bool) public approvedTargets;

    /// @notice Current protocol fee in basis points, taken from the swap output.
    uint16 public feeBps;

    /// @notice Recipient of the protocol fee. Must be non-zero whenever `feeBps > 0`.
    address public feeRecipient;

    /// @notice Parameters for a single settlement. Amounts are in the tokens' smallest units.
    /// @dev Field order/types are part of the external ABI consumed by the frontend
    ///      (`apps/frontend/src/abi/aggregatorRouter.ts`); do not reorder or retype.
    struct SwapParams {
        address tokenIn; // input token, or NATIVE for ETH
        uint256 amountIn; // amount of tokenIn to swap (smallest units)
        address tokenOut; // output token, or NATIVE for ETH
        uint256 minOut; // slippage floor on measured output; reverts if unmet
        address target; // provider contract to execute the swap against (must be approved)
        address allowanceTarget; // spender to approve for tokenIn (often == target); 0 to skip
        bytes callData; // provider-supplied calldata
        uint256 value; // native value to forward to target
        uint256 deadline; // unix timestamp after which the swap reverts
    }

    /// @notice Parameters for a single cross-chain bridge settlement. Amounts are in `tokenIn`'s
    ///         smallest units. Unlike {SwapParams} there is no `minOut`/`tokenOut` measurement: the
    ///         output lands on the destination chain, which a source-chain contract cannot observe,
    ///         so the slippage floor is enforced by the bridge's own calldata (`toAmountMin`), not
    ///         here. This router only takes custody on the source chain, skims an optional input-side
    ///         fee, and forwards the (allowlisted) bridge calldata. `tokenOut`/`toChainId` are
    ///         informational (event only).
    /// @dev    Field order/types are part of the external ABI consumed by the frontend
    ///         (`apps/frontend/src/abi/aggregatorRouter.ts`); do not reorder or retype.
    struct BridgeParams {
        address tokenIn; // input token on the source chain, or NATIVE for ETH
        uint256 amountIn; // total pulled from the caller (smallest units)
        uint256 bridgeAmount; // amount handed to the bridge; MUST equal the bridge calldata's
            // fromAmount. The fee is `amountIn - bridgeAmount`.
        address target; // bridge entrypoint to execute against (must be approved)
        address allowanceTarget; // spender to approve for tokenIn (often == target); 0 to skip
        bytes callData; // bridge-supplied calldata
        uint256 value; // native value to forward to target
        uint256 deadline; // unix timestamp after which the source tx reverts
        uint256 toChainId; // destination chain id (informational; emitted in the event)
        address tokenOut; // destination token (informational; NOT measured on this chain)
    }

    /// @notice Emitted when a target's allowlist status changes.
    event TargetApprovalSet(address indexed target, bool approved);
    /// @notice Emitted when the protocol fee or its recipient changes.
    event FeeUpdated(uint16 feeBps, address indexed feeRecipient);
    /// @notice Emitted on a successful settlement. `amountOut` is the net paid to the user (post-fee).
    event SwapExecuted(
        address indexed user,
        address indexed tokenIn,
        address indexed tokenOut,
        address target,
        uint256 amountIn,
        uint256 amountOut,
        uint256 fee
    );
    /// @notice Emitted when the owner rescues stray tokens/ETH.
    event Rescued(address indexed token, address indexed to, uint256 amount);
    /// @notice Emitted when a cross-chain bridge is initiated on the source chain. `bridgeAmount` is
    ///         what was handed to the bridge; `fee` is the input-side protocol fee retained. The
    ///         destination output is NOT known here (it lands on `toChainId` later).
    event BridgeInitiated(
        address indexed user,
        address indexed tokenIn,
        uint256 toChainId,
        address tokenOut,
        address target,
        uint256 amountIn,
        uint256 bridgeAmount,
        uint256 fee
    );

    /// @notice The deadline has passed.
    error DeadlineExpired();
    /// @notice `target` (or `allowanceTarget`) is not on the allowlist.
    error TargetNotApproved(address target);
    /// @notice Measured output was below the caller's `minOut` floor.
    error InsufficientOutput(uint256 received, uint256 minOut);
    /// @notice `msg.value` did not match the expected native amount for the swap.
    error InvalidNativeValue();
    /// @notice The provider call reverted; `returnData` carries the (bounded) revert reason.
    error SwapCallFailed(bytes returnData);
    /// @notice A required address argument was the zero address.
    error ZeroAddress();
    /// @notice `amountIn` was zero.
    error ZeroAmount();
    /// @notice `tokenIn` and `tokenOut` were the same token (unsupported).
    error IdenticalTokens();
    /// @notice `target`/`allowanceTarget` equals `tokenIn` — rejected to prevent approval abuse.
    error InvalidTarget();
    /// @notice Requested fee exceeds `MAX_FEE_BPS`.
    error FeeTooHigh(uint16 feeBps, uint16 maxFeeBps);
    /// @notice A native (ETH) transfer failed.
    error NativeTransferFailed();
    /// @notice `bridgeAmount` was zero or exceeded `amountIn`.
    error InvalidBridgeAmount();
    /// @notice The implied bridge fee (`amountIn - bridgeAmount`) exceeded the configured `feeBps`.
    error BridgeFeeTooHigh();

    /// @param initialOwner Address that receives ownership (allowlist / fee / pause / rescue rights).
    constructor(address initialOwner) Ownable(initialOwner) {}

    // --------------------------------------------------------------------- //
    // Admin (access control surface)                                        //
    // --------------------------------------------------------------------- //

    /// @notice Add or remove a settlement target / allowance spender from the allowlist.
    /// @param target The provider contract or spender address.
    /// @param approved True to allow, false to revoke.
    function setTargetApproval(address target, bool approved) external onlyOwner {
        if (target == address(0)) revert ZeroAddress();
        approvedTargets[target] = approved;
        emit TargetApprovalSet(target, approved);
    }

    /// @notice Set the protocol fee (bps) and its recipient.
    /// @param newFeeBps New fee in basis points; must be `<= MAX_FEE_BPS`.
    /// @param newRecipient Fee recipient; must be non-zero when `newFeeBps > 0`.
    function setFee(uint16 newFeeBps, address newRecipient) external onlyOwner {
        if (newFeeBps > MAX_FEE_BPS) revert FeeTooHigh(newFeeBps, MAX_FEE_BPS);
        if (newFeeBps > 0 && newRecipient == address(0)) revert ZeroAddress();
        feeBps = newFeeBps;
        feeRecipient = newRecipient;
        emit FeeUpdated(newFeeBps, newRecipient);
    }

    /// @notice Pause `executeSwap`.
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Resume `executeSwap`.
    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Recover tokens/ETH accidentally left in the router. The router is not meant to custody
    ///         funds between transactions, so any balance here is stray. Owner-trusted (see contract
    ///         docs); cannot touch in-flight funds because `executeSwap` is atomic and non-reentrant.
    /// @param token Token to rescue, or `NATIVE` for ETH.
    /// @param to Recipient of the rescued balance.
    /// @param amount Amount to rescue.
    function rescue(address token, address to, uint256 amount) external onlyOwner {
        if (to == address(0)) revert ZeroAddress();
        if (token == NATIVE) {
            _sendNative(to, amount);
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
        emit Rescued(token, to, amount);
    }

    // --------------------------------------------------------------------- //
    // Core                                                                  //
    // --------------------------------------------------------------------- //

    /// @notice Execute a provider swap with slippage / deadline / target / custody guards.
    /// @param p The swap parameters (see {SwapParams}).
    /// @return amountOut Net output delivered to the caller (after fee).
    function executeSwap(SwapParams calldata p)
        external
        payable
        nonReentrant
        whenNotPaused
        returns (uint256 amountOut)
    {
        if (block.timestamp > p.deadline) revert DeadlineExpired();
        if (p.amountIn == 0) revert ZeroAmount();
        if (p.tokenIn == p.tokenOut) revert IdenticalTokens();
        if (!approvedTargets[p.target]) revert TargetNotApproved(p.target);
        if (p.allowanceTarget != address(0) && !approvedTargets[p.allowanceTarget]) {
            revert TargetNotApproved(p.allowanceTarget);
        }
        // Defense-in-depth: even if a token were mistakenly allowlisted, it can never be used as the
        // settlement call/spender, closing the `target == token` + `transferFrom` drain vector.
        if (p.target == p.tokenIn || p.allowanceTarget == p.tokenIn) revert InvalidTarget();

        // 1. Snapshot balances (before taking custody) so we can measure output and refund dust.
        //    `nativeBefore` excludes `msg.value` (already credited), i.e. only pre-existing stray ETH.
        uint256 tokenInBefore = p.tokenIn == NATIVE ? 0 : _balanceOf(p.tokenIn, address(this));
        uint256 tokenOutBefore = _balanceOf(p.tokenOut, address(this));
        uint256 nativeBefore = address(this).balance - msg.value;

        // 2. Take custody of the input and (for ERC20) approve the spender just-in-time.
        _pullInput(p);

        // 3. Execute the provider calldata (bounded revert-data copy guards against a returndata bomb).
        _executeCall(p.target, p.value, p.callData);

        // 4. Reset any residual approval so the router never leaves standing allowances.
        if (p.tokenIn != NATIVE && p.allowanceTarget != address(0)) {
            IERC20(p.tokenIn).forceApprove(p.allowanceTarget, 0);
        }

        // 5. Refund unspent ERC20 input (a partial-fill route may not consume all of amountIn).
        if (p.tokenIn != NATIVE) {
            uint256 tokenInNow = _balanceOf(p.tokenIn, address(this));
            if (tokenInNow > tokenInBefore) {
                IERC20(p.tokenIn).safeTransfer(msg.sender, tokenInNow - tokenInBefore);
            }
        }

        // 6. Refund leftover native (unforwarded msg.value + any ETH the target refunds). Skipped
        //    when the output IS native, since that balance is the swap output measured in step 7.
        if (p.tokenOut != NATIVE) {
            uint256 nativeNow = address(this).balance;
            if (nativeNow > nativeBefore) {
                _sendNative(msg.sender, nativeNow - nativeBefore);
            }
        }

        // 7. Measure real output and enforce the slippage floor.
        uint256 received = _balanceOf(p.tokenOut, address(this)) - tokenOutBefore;
        if (received < p.minOut) revert InsufficientOutput(received, p.minOut);

        // 8. Take fee and pay the user.
        uint256 fee = (received * feeBps) / BPS_DENOMINATOR;
        amountOut = received - fee;
        if (fee > 0) _payOut(p.tokenOut, feeRecipient, fee);
        _payOut(p.tokenOut, msg.sender, amountOut);

        emit SwapExecuted(msg.sender, p.tokenIn, p.tokenOut, p.target, p.amountIn, amountOut, fee);
    }

    /// @notice Initiate a cross-chain bridge by forwarding an allowlisted provider's calldata on the
    ///         source chain, taking custody and skimming an optional input-side fee.
    /// @dev    A bridge delivers output on the DESTINATION chain, which this contract cannot observe,
    ///         so — unlike {executeSwap} — there is NO output/`minOut` measurement here. The slippage
    ///         floor is enforced by the bridge's own calldata (`toAmountMin`); this router adds
    ///         source-side custody, a trusted-target allowlist, reentrancy protection, approval
    ///         reset, dust/native refunds, and an optional fee. Robustness invariant: the router
    ///         approves and the bridge pulls exactly `bridgeAmount`, which is the fromAmount the
    ///         provider's calldata was built for — so the approval can never mismatch the calldata.
    ///         The fee (`amountIn - bridgeAmount`) is capped at the configured `feeBps` so a crafted
    ///         call cannot overcharge the caller.
    /// @param p The bridge parameters (see {BridgeParams}).
    function executeBridge(BridgeParams calldata p)
        external
        payable
        nonReentrant
        whenNotPaused
    {
        if (block.timestamp > p.deadline) revert DeadlineExpired();
        if (p.amountIn == 0) revert ZeroAmount();
        if (p.bridgeAmount == 0 || p.bridgeAmount > p.amountIn) revert InvalidBridgeAmount();
        if (!approvedTargets[p.target]) revert TargetNotApproved(p.target);
        if (p.allowanceTarget != address(0) && !approvedTargets[p.allowanceTarget]) {
            revert TargetNotApproved(p.allowanceTarget);
        }
        // Defense-in-depth: a mis-allowlisted input token can never be used as the call/spender,
        // closing the `target == token` + `transferFrom` drain vector (see {executeSwap}).
        if (p.target == p.tokenIn || p.allowanceTarget == p.tokenIn) revert InvalidTarget();

        // Fee is skimmed from the INPUT (the destination output is on another chain, unreachable
        // here). Cap it at the configured rate so a crafted `bridgeAmount` can't overcharge.
        uint256 fee = p.amountIn - p.bridgeAmount;
        if (fee > (p.amountIn * feeBps) / BPS_DENOMINATOR) revert BridgeFeeTooHigh();

        // Snapshot balances before taking custody, to refund any un-consumed input / native after.
        // `nativeBefore` excludes `msg.value` (already credited): only pre-existing stray ETH.
        uint256 nativeBefore = address(this).balance - msg.value;
        uint256 tokenInBefore;

        if (p.tokenIn == NATIVE) {
            // Native input: the whole input arrives as msg.value; we forward `bridgeAmount` to the
            // bridge and retain `fee`. Native bridges that require an extra messaging fee BEYOND the
            // bridged amount are unsupported here (that would need msg.value > amountIn).
            if (msg.value != p.amountIn || p.value != p.bridgeAmount) revert InvalidNativeValue();
        } else {
            // ERC20 input: any msg.value is an extra native messaging fee, forwarded as-is.
            if (msg.value != p.value) revert InvalidNativeValue();
            tokenInBefore = _balanceOf(p.tokenIn, address(this));
            IERC20(p.tokenIn).safeTransferFrom(msg.sender, address(this), p.amountIn);
            if (p.allowanceTarget != address(0)) {
                // Approve exactly the bridged amount — never the fee — so the bridge cannot pull it.
                IERC20(p.tokenIn).forceApprove(p.allowanceTarget, p.bridgeAmount);
            }
        }

        // Forward the bridge calldata (bounded revert-data copy guards against a returndata bomb).
        _executeCall(p.target, p.value, p.callData);

        // Reset any residual approval so the router never leaves standing allowances.
        if (p.tokenIn != NATIVE && p.allowanceTarget != address(0)) {
            IERC20(p.tokenIn).forceApprove(p.allowanceTarget, 0);
        }

        // Pay the protocol fee from the retained input.
        if (fee > 0) _payOut(p.tokenIn, feeRecipient, fee);

        // Refund any input the bridge did not consume (defensive: a bridge normally pulls exactly
        // `bridgeAmount`). For ERC20 this is measured above the pre-pull snapshot; the fee has
        // already left the router, so this refunds only a genuine bridge shortfall to the caller.
        if (p.tokenIn != NATIVE) {
            uint256 tokenInNow = _balanceOf(p.tokenIn, address(this));
            if (tokenInNow > tokenInBefore) {
                IERC20(p.tokenIn).safeTransfer(msg.sender, tokenInNow - tokenInBefore);
            }
        }
        // Refund leftover native above the pre-call snapshot (unforwarded value, a bridge native
        // refund, or — for native input — a partial pull).
        uint256 nativeNow = address(this).balance;
        if (nativeNow > nativeBefore) {
            _sendNative(msg.sender, nativeNow - nativeBefore);
        }

        emit BridgeInitiated(
            msg.sender, p.tokenIn, p.toChainId, p.tokenOut, p.target, p.amountIn, p.bridgeAmount, fee
        );
    }

    // --------------------------------------------------------------------- //
    // Internal helpers                                                      //
    // --------------------------------------------------------------------- //

    /// @dev Validate native accounting and take custody of the input; approve the spender for ERC20.
    function _pullInput(SwapParams calldata p) private {
        if (p.tokenIn == NATIVE) {
            // Native input: the caller must send exactly amountIn, and we can forward at most that.
            if (msg.value != p.amountIn || p.value > msg.value) revert InvalidNativeValue();
        } else {
            // ERC20 input: any native sent must exactly equal what we forward to the target.
            if (msg.value != p.value) revert InvalidNativeValue();
            IERC20(p.tokenIn).safeTransferFrom(msg.sender, address(this), p.amountIn);
            if (p.allowanceTarget != address(0)) {
                IERC20(p.tokenIn).forceApprove(p.allowanceTarget, p.amountIn);
            }
        }
    }

    /// @dev Low-level call to the provider with a bounded copy of revert data on failure. Copying at
    ///      most `MAX_RETURNDATA` bytes prevents a misbehaving (though allowlisted) target from
    ///      returning a huge payload to grief the caller's gas, while keeping the reason debuggable.
    function _executeCall(address target, uint256 value, bytes calldata data) private {
        bool ok;
        uint256 size;
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            calldatacopy(ptr, data.offset, data.length)
            ok := call(gas(), target, value, ptr, data.length, 0, 0)
            size := returndatasize()
        }
        if (!ok) {
            if (size > MAX_RETURNDATA) size = MAX_RETURNDATA;
            bytes memory ret = new bytes(size);
            assembly ("memory-safe") {
                returndatacopy(add(ret, 0x20), 0, size)
            }
            revert SwapCallFailed(ret);
        }
    }

    /// @dev Pay `amount` of `token` (or native) to `to`. No-op on zero.
    function _payOut(address token, address to, uint256 amount) private {
        if (amount == 0) return;
        if (token == NATIVE) {
            _sendNative(to, amount);
        } else {
            IERC20(token).safeTransfer(to, amount);
        }
    }

    /// @dev Forward native value, reverting with a typed error on failure.
    function _sendNative(address to, uint256 amount) private {
        (bool ok,) = to.call{value: amount}("");
        if (!ok) revert NativeTransferFailed();
    }

    /// @dev Balance of `token` (or native) held by `who`.
    function _balanceOf(address token, address who) private view returns (uint256) {
        return token == NATIVE ? who.balance : IERC20(token).balanceOf(who);
    }

    /// @notice Accept ETH refunds from target contracts during a swap.
    receive() external payable {}
}
