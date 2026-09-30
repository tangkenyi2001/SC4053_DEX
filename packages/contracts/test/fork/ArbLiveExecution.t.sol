// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AggregatorRouter} from "../../src/AggregatorRouter.sol";

/// @notice Forks LIVE Arbitrum (or any chain) and runs a REAL backend quote through an
///         ALREADY-DEPLOYED AggregatorRouter — proving the on-chain deployment settles a real
///         swap, with no real money (a local fork of chain state).
///
/// All parameters come from env vars fed by a real `POST /quote`; see test/fork/run-arb-live.sh
/// for a one-command runner. The test SKIPS cleanly (no revert, no failure) unless RPC_URL,
/// ROUTER and CALLDATA are all set, so a normal `forge test` is unaffected.
contract ArbLiveExecutionTest is Test {
    function _configured() internal view returns (bool) {
        return bytes(vm.envOr("RPC_URL", string(""))).length > 0
            && vm.envOr("ROUTER", address(0)) != address(0)
            && vm.envOr("CALLDATA", bytes("")).length > 0;
    }

    /// @dev Build params from env in their own frame (keeps the test's stack shallow — no via-ir).
    function _params() internal view returns (AggregatorRouter.SwapParams memory p) {
        p.tokenIn = vm.envAddress("TOKEN_IN");
        p.amountIn = vm.envUint("AMOUNT_IN");
        p.tokenOut = vm.envAddress("TOKEN_OUT");
        p.minOut = vm.envUint("MIN_OUT");
        p.target = vm.envAddress("TARGET");
        p.allowanceTarget = vm.envAddress("ALLOWANCE_TARGET");
        p.callData = vm.envBytes("CALLDATA");
        p.value = vm.envUint("VALUE");
        p.deadline = block.timestamp + 3600;
    }

    function test_LiveSwapThroughDeployedRouter() public {
        if (!_configured()) {
            emit log("SKIP: set RPC_URL + ROUTER + CALLDATA (see test/fork/run-arb-live.sh)");
            return;
        }
        vm.createSelectFork(vm.envString("RPC_URL"));

        AggregatorRouter router = AggregatorRouter(payable(vm.envAddress("ROUTER")));
        AggregatorRouter.SwapParams memory p = _params();

        address user = makeAddr("live-user");
        deal(p.tokenIn, user, p.amountIn);
        vm.deal(user, p.value + 1 ether); // native for gas + any forwarded value

        uint256 balBefore = IERC20(p.tokenOut).balanceOf(user);

        vm.startPrank(user);
        IERC20(p.tokenIn).approve(address(router), p.amountIn);
        uint256 out = router.executeSwap{value: p.value}(p);
        vm.stopPrank();

        uint256 gained = IERC20(p.tokenOut).balanceOf(user) - balBefore;
        emit log_named_uint("tokenOut received (smallest units)", gained);
        emit log_named_uint("minOut required", p.minOut);

        assertGe(gained, p.minOut, "received below minOut");
        assertEq(out, gained, "executeSwap return != measured delta");
        assertEq(IERC20(p.tokenOut).balanceOf(address(router)), 0, "router kept output");
    }
}
