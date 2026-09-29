// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {AggregatorRouter} from "../src/AggregatorRouter.sol";
import {ApprovedTargets} from "../script/ApprovedTargets.sol";

/// @notice Validates the per-chain approved-target registry the deploy script uses: every supported
///         chain has a non-empty, zero-free target set, each entry approves on a fresh router, and
///         an unlisted address stays disallowed (the router's core safety invariant).
contract DeployApprovalsTest is Test {
    uint256[4] chains = [uint256(1), 42161, 8453, 56];

    function test_EveryChainHasTargetsThatApprove() public {
        for (uint256 c; c < chains.length; ++c) {
            address[] memory targets = ApprovedTargets.forChain(chains[c]);
            assertGt(targets.length, 0, "chain has no approved targets");

            AggregatorRouter router = new AggregatorRouter(address(this));
            for (uint256 i; i < targets.length; ++i) {
                assertTrue(targets[i] != address(0), "zero target in registry");
                router.setTargetApproval(targets[i], true);
                assertTrue(router.approvedTargets(targets[i]), "target not approved");
            }
            // A contract that is NOT in the registry must remain disallowed.
            assertFalse(router.approvedTargets(address(0xBEEF)), "unexpected approval");
        }
    }

    function test_UnsupportedChainReturnsEmpty() public pure {
        assertEq(ApprovedTargets.forChain(999_999).length, 0, "unsupported chain should be empty");
    }
}
