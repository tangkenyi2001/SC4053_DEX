// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {AggregatorRouter} from "../src/AggregatorRouter.sol";

/// @notice Deploys AggregatorRouter. After deploy, the owner must approve each provider target
///         (fynd / OKX / 1inch settlement + allowance contracts) via `setTargetApproval`.
///
/// Run:  RPC_URL=https://... PRIVATE_KEY=0x... \
///       forge script script/Deploy.s.sol --rpc-url $RPC_URL --broadcast
contract Deploy is Script {
    function run() external returns (AggregatorRouter router) {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address owner = vm.addr(pk);

        vm.startBroadcast(pk);
        router = new AggregatorRouter(owner);
        vm.stopBroadcast();

        console2.log("AggregatorRouter deployed at:", address(router));
        console2.log("Owner:", owner);
        console2.log("Next: call setTargetApproval() for each provider target/allowance contract.");
    }
}
