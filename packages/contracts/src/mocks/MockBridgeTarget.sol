// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

import {AggregatorRouter} from "../AggregatorRouter.sol";

/// @notice Simulates a bridge's SOURCE-side entrypoint (e.g. the LI.FI diamond) for unit tests. A
///         bridge locks/deposits the input on the source chain and delivers output on the
///         destination chain in a later, separate transaction — so these functions only take the
///         input; there is nothing to pay back on this chain. Exercises the router's
///         `executeBridge` custody / fee / approval-reset / refund paths.
contract MockBridgeTarget {
    using SafeERC20 for IERC20;

    event Deposited(address token, uint256 amount);

    /// @dev ERC20 deposit: pulls exactly `amount` of `token` from the caller (the router), via the
    ///      approval the router granted. Mirrors a bridge locking `fromAmount` on the source chain.
    ///      Payable so it can also receive a forwarded native messaging fee (kept by the bridge).
    function deposit(address token, uint256 amount) external payable {
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(token, amount);
    }

    /// @dev ERC20 deposit that pulls LESS than the router approved (`pull` < bridgeAmount), to
    ///      exercise the router's refund of the un-consumed remainder to the user.
    function depositPartial(address token, uint256 pull) external {
        IERC20(token).safeTransferFrom(msg.sender, address(this), pull);
        emit Deposited(token, pull);
    }

    /// @dev Native deposit: keeps the forwarded ETH (`msg.value`). Mirrors bridging the native asset.
    function depositNative() external payable {
        emit Deposited(address(0), msg.value);
    }

    /// @dev Native deposit that refunds part of the forwarded ETH, to exercise the native-refund
    ///      path (a bridge that over-charged native and returns the difference).
    function depositNativePartial(uint256 keepEth) external payable {
        require(msg.value >= keepEth, "not enough eth");
        uint256 refund = msg.value - keepEth;
        if (refund > 0) {
            (bool ok,) = msg.sender.call{value: refund}("");
            require(ok, "refund failed");
        }
        emit Deposited(address(0), keepEth);
    }

    receive() external payable {}
}

/// @notice Malicious bridge target that tries to re-enter the router during a bridge, to prove the
///         `nonReentrant` guard holds (the re-entrant call reverts, reverting the whole bridge).
contract ReentrantBridgeTarget {
    AggregatorRouter public immutable router;

    constructor(AggregatorRouter _router) {
        router = _router;
    }

    function attack(AggregatorRouter.BridgeParams calldata p) external {
        router.executeBridge(p);
    }
}
