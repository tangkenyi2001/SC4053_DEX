// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {AggregatorRouter} from "../src/AggregatorRouter.sol";
import {ApprovedTargets} from "./ApprovedTargets.sol";

/// @notice Deploys AggregatorRouter and allowlists the current chain's provider settlement +
///         allowance contracts (from ApprovedTargets). Run once per chain; the approved-target set
///         is selected by `block.chainid`, so the same command works on Ethereum / Arbitrum / Base
///         / BSC. Record the deployed address in the frontend env as VITE_ROUTER_<chainId>.
///
/// Run:  RPC_URL=https://<chain-rpc> PRIVATE_KEY=0x... \
///       forge script script/Deploy.s.sol --rpc-url $RPC_URL --broadcast
contract Deploy is Script {
    function run() external returns (AggregatorRouter router) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address owner = vm.addr(pk);

        vm.startBroadcast(pk);
        router = new AggregatorRouter(owner);
        uint256 approved = _approveChainTargets(router);
        vm.stopBroadcast();

        console2.log("AggregatorRouter deployed at:", address(router));
        console2.log("Owner:", owner);
        console2.log("Chain id:", block.chainid);
        console2.log("Approved provider targets:", approved);
        if (approved == 0) {
            console2.log("WARNING: no targets configured for this chain - see ApprovedTargets.sol");
        }
    }

    /// @dev Allowlist every provider target for `block.chainid`. Returns the count approved.
    function _approveChainTargets(AggregatorRouter router) internal returns (uint256) {
        address[] memory targets = ApprovedTargets.forChain(block.chainid);
        for (uint256 i; i < targets.length; ++i) {
            router.setTargetApproval(targets[i], true);
        }
        return targets.length;
    }
}
