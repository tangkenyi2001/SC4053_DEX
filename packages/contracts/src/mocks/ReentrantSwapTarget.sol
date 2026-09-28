// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {AggregatorRouter} from "../AggregatorRouter.sol";

/// @notice Malicious target that tries to re-enter the router during a swap. Used to prove the
///         `nonReentrant` guard holds. `attack()` reverts because the outer call still holds the
///         reentrancy lock, so the whole swap reverts.
contract ReentrantSwapTarget {
    AggregatorRouter public immutable router;

    constructor(AggregatorRouter _router) {
        router = _router;
    }

    function attack(AggregatorRouter.SwapParams calldata p) external {
        router.executeSwap(p);
    }
}
