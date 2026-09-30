// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AggregatorRouter} from "../../src/AggregatorRouter.sol";

/// @notice Forks a LIVE source chain and runs a REAL LI.FI bridge quote through
///         AggregatorRouter.executeBridge — proving the router settles genuine cross-chain calldata
///         on-chain, with no real money (a local fork of chain state). Only the SOURCE leg runs on a
///         fork; the destination delivery happens on another chain minutes later and is out of scope
///         (its floor is the bridge's own `toAmountMin`, not this router).
///
/// The backend quotes in ROUTER mode, so the calldata is built with `fromAddress` = the configured
/// router (env ROUTER). Some bridge facets tie behavior to that address, so we make the caller BE that
/// address: `vm.etch` overlays the current router's code at ROUTER. This is faithful because the new
/// code shares the deployed router's storage LAYOUT (no state vars were added), so the live allowlist
/// (incl. the LI.FI diamond) and owner are preserved; if the target isn't allowlisted on this fork we
/// approve it as the owner. `executeBridge` then runs with `msg.sender == fromAddress`.
///
/// All parameters come from env vars fed by a real `POST /bridge`; see test/fork/run-bridge-live.sh
/// for a per-chain runner. SKIPS cleanly unless RPC_URL, ROUTER, TARGET and CALLDATA are set.
contract BridgeLiveExecutionTest is Test {
    address constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;

    function _configured() internal view returns (bool) {
        return bytes(vm.envOr("RPC_URL", string(""))).length > 0
            && vm.envOr("ROUTER", address(0)) != address(0)
            && vm.envOr("TARGET", address(0)) != address(0)
            && vm.envOr("CALLDATA", bytes("")).length > 0;
    }

    /// @dev Build params from env in their own frame (keeps the test's stack shallow — no via-ir).
    function _params() internal view returns (AggregatorRouter.BridgeParams memory p) {
        p.tokenIn = vm.envAddress("TOKEN_IN");
        p.amountIn = vm.envUint("AMOUNT_IN");
        p.bridgeAmount = vm.envUint("BRIDGE_AMOUNT");
        p.target = vm.envAddress("TARGET");
        p.allowanceTarget = vm.envAddress("ALLOWANCE_TARGET");
        p.callData = vm.envBytes("CALLDATA");
        p.value = vm.envUint("VALUE");
        p.deadline = block.timestamp + 3600;
        p.toChainId = vm.envOr("TO_CHAIN", uint256(0));
        p.tokenOut = vm.envOr("TOKEN_OUT", address(0));
    }

    function test_LiveBridgeThroughRouter() public {
        if (!_configured()) {
            emit log("SKIP: set RPC_URL + ROUTER + TARGET + CALLDATA (see test/fork/run-bridge-live.sh)");
            return;
        }
        vm.createSelectFork(vm.envString("RPC_URL"));

        address routerAddr = vm.envAddress("ROUTER");
        // Overlay the current router code at the quoted router address so `msg.sender == fromAddress`
        // and `executeBridge` exists there. Storage (allowlist, owner) is the fork's live state.
        vm.etch(routerAddr, address(new AggregatorRouter(address(this))).code);
        AggregatorRouter router = AggregatorRouter(payable(routerAddr));

        AggregatorRouter.BridgeParams memory p = _params();

        // Ensure the bridge target + spender are allowlisted on this fork (approve as owner if not).
        address o = router.owner();
        if (!router.approvedTargets(p.target)) {
            vm.prank(o);
            router.setTargetApproval(p.target, true);
        }
        if (p.allowanceTarget != address(0) && p.allowanceTarget != p.target
            && !router.approvedTargets(p.allowanceTarget)) {
            vm.prank(o);
            router.setTargetApproval(p.allowanceTarget, true);
        }

        address user = makeAddr("live-bridge-user");
        bool nativeIn = p.tokenIn == NATIVE;
        uint256 msgValue = nativeIn ? p.amountIn : p.value;

        if (nativeIn) {
            vm.deal(user, p.amountIn + 1 ether); // input + gas headroom
        } else {
            deal(p.tokenIn, user, p.amountIn);
            vm.deal(user, msgValue + 1 ether); // native messaging fee (if any) + gas
        }

        uint256 tokenInBefore = nativeIn ? user.balance : IERC20(p.tokenIn).balanceOf(user);

        vm.startPrank(user);
        if (!nativeIn) IERC20(p.tokenIn).approve(address(router), p.amountIn);
        router.executeBridge{value: msgValue}(p); // reverts here if the real bridge call fails
        vm.stopPrank();

        // The router must retain nothing (custody is atomic; dust/fee are paid out or refunded).
        assertEq(IERC20(p.tokenIn).balanceOf(address(router)), 0, "router kept ERC20 input");
        assertEq(address(router).balance, 0, "router kept native");

        // The user was debited (the bridge consumed the input on the source chain).
        uint256 tokenInAfter = nativeIn ? user.balance : IERC20(p.tokenIn).balanceOf(user);
        emit log_named_uint("bridgeAmount (source, smallest units)", p.bridgeAmount);
        assertLt(tokenInAfter, tokenInBefore, "user was not debited");
    }
}
