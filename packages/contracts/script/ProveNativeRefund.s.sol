// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {AggregatorRouter} from "../src/AggregatorRouter.sol";

/// @notice Broadcasts a REAL native-ETH-in swap through the DEPLOYED AggregatorRouter with a
///         deliberate leftover, so the Log #11 refund branch returns the unforwarded ETH to the
///         caller — visible as an internal transfer on the block explorer. This is the on-chain
///         proof that the native-refund fix works: a normal swap forwards 100% of msg.value and
///         refunds nothing, so we intentionally under-forward (`p.value < amountIn`).
///
/// All swap fields come from a real native-in `POST /quote` (token_in = the NATIVE sentinel), fed
/// as env vars by test/fork/run-native-refund-live.sh. `EXTRA_WEI` is the deliberate overpay that
/// MUST come back. The runner simulates first (free) and only broadcasts on demand.
contract ProveNativeRefund is Script {
    address constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;

    function run() external {
        AggregatorRouter router = AggregatorRouter(payable(vm.envAddress("ROUTER")));
        uint256 forwarded = vm.envUint("VALUE");   // ETH the provider swap actually consumes
        uint256 extra = vm.envUint("EXTRA_WEI");   // deliberate leftover -> must be refunded
        uint256 amountIn = forwarded + extra;      // == msg.value (native input requires this)

        AggregatorRouter.SwapParams memory p;
        p.tokenIn = NATIVE;
        p.amountIn = amountIn;
        p.tokenOut = vm.envAddress("TOKEN_OUT");
        p.minOut = vm.envUint("MIN_OUT");
        p.target = vm.envAddress("TARGET");
        p.allowanceTarget = address(0);            // native input: no ERC20 approval needed
        p.callData = vm.envBytes("CALLDATA");
        p.value = forwarded;                       // forward only `forwarded`; keep `extra`
        p.deadline = block.timestamp + 3600;

        address caller = vm.addr(vm.envUint("PRIVATE_KEY"));
        uint256 balBefore = caller.balance;

        vm.startBroadcast(vm.envUint("PRIVATE_KEY"));
        router.executeSwap{value: amountIn}(p);
        vm.stopBroadcast();

        // In simulation (-vvv) this shows the net effect, ignoring gas: you spent `forwarded` ETH
        // for tokenOut and the `extra` leftover was refunded by the Log #11 branch.
        console2.log("caller ETH before  :", balBefore);
        console2.log("caller ETH after   :", caller.balance);
        console2.log("deliberate leftover:", extra, "(must be refunded to caller)");
    }
}
