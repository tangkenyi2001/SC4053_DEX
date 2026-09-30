// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {AggregatorRouter} from "../src/AggregatorRouter.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockBridgeTarget, ReentrantBridgeTarget} from "../src/mocks/MockBridgeTarget.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @notice Unit tests for `executeBridge` — the cross-chain settlement path. Unlike `executeSwap`,
///         there is NO destination output measured on this chain (the bridge delivers on the dest
///         chain later), so these tests assert source-side behavior: custody, the input-side fee and
///         its cap, the approve==bridgeAmount invariant, approval reset, remainder/native refunds,
///         and the guards (allowlist, deadline, reentrancy, pause).
contract AggregatorRouterBridgeTest is Test {
    AggregatorRouter router;
    MockERC20 tokenIn;
    MockBridgeTarget bridge;

    address owner = address(this);
    address user = makeAddr("user");
    address feeRecipient = makeAddr("feeRecipient");

    address constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;
    // Informational-only fields on the destination chain (never touched by the source router).
    uint256 constant DEST_CHAIN = 42161;
    address constant DEST_TOKEN = 0xaf88d065e77c8cC2239327C5EDb3A432268e5831;

    uint256 constant AMOUNT_IN = 1_000e18;

    function setUp() public {
        router = new AggregatorRouter(owner);
        tokenIn = new MockERC20("In", "IN");
        bridge = new MockBridgeTarget();

        router.setTargetApproval(address(bridge), true);

        tokenIn.mint(user, AMOUNT_IN);
        vm.prank(user);
        tokenIn.approve(address(router), type(uint256).max);
    }

    // --- helpers ------------------------------------------------------------------------------- //

    function _erc20Params(uint256 amountIn, uint256 bridgeAmount, uint256 deadline)
        internal
        view
        returns (AggregatorRouter.BridgeParams memory)
    {
        bytes memory callData =
            abi.encodeCall(MockBridgeTarget.deposit, (address(tokenIn), bridgeAmount));
        return AggregatorRouter.BridgeParams({
            tokenIn: address(tokenIn),
            amountIn: amountIn,
            bridgeAmount: bridgeAmount,
            target: address(bridge),
            allowanceTarget: address(bridge),
            callData: callData,
            value: 0,
            deadline: deadline,
            toChainId: DEST_CHAIN,
            tokenOut: DEST_TOKEN
        });
    }

    function _nativeParams(uint256 amountIn, uint256 bridgeAmount, bytes memory callData)
        internal
        view
        returns (AggregatorRouter.BridgeParams memory)
    {
        return AggregatorRouter.BridgeParams({
            tokenIn: NATIVE,
            amountIn: amountIn,
            bridgeAmount: bridgeAmount,
            target: address(bridge),
            allowanceTarget: address(0), // native: nothing to approve
            callData: callData,
            value: bridgeAmount,
            deadline: block.timestamp + 1,
            toChainId: DEST_CHAIN,
            tokenOut: DEST_TOKEN
        });
    }

    // --- happy paths --------------------------------------------------------------------------- //

    function test_Bridge_ERC20_NoFee() public {
        vm.prank(user);
        router.executeBridge(_erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1));

        assertEq(tokenIn.balanceOf(address(bridge)), AMOUNT_IN, "bridge did not receive input");
        assertEq(tokenIn.balanceOf(user), 0, "user not debited");
        // Router keeps no residual balance or approval.
        assertEq(tokenIn.balanceOf(address(router)), 0, "router retained input");
        assertEq(tokenIn.allowance(address(router), address(bridge)), 0, "approval not reset");
    }

    function test_Bridge_ERC20_TakesInputFee() public {
        router.setFee(50, feeRecipient); // 0.5% cap
        uint256 fee = (AMOUNT_IN * 50) / 10_000; // 5e18
        uint256 bridgeAmount = AMOUNT_IN - fee;

        vm.prank(user);
        router.executeBridge(_erc20Params(AMOUNT_IN, bridgeAmount, block.timestamp + 1));

        assertEq(tokenIn.balanceOf(address(bridge)), bridgeAmount, "bridge got wrong amount");
        assertEq(tokenIn.balanceOf(feeRecipient), fee, "fee not paid to recipient");
        assertEq(tokenIn.balanceOf(user), 0, "user not fully debited");
        assertEq(tokenIn.balanceOf(address(router)), 0, "router retained funds");
    }

    function test_Bridge_ERC20_ForwardsNativeMessagingFee() public {
        // Some ERC20 bridges need a native messaging fee: msg.value is forwarded as-is to the bridge.
        uint256 nativeFee = 0.01 ether;
        AggregatorRouter.BridgeParams memory p = _erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1);
        p.value = nativeFee;

        vm.deal(user, nativeFee);
        vm.prank(user);
        router.executeBridge{value: nativeFee}(p);

        assertEq(address(bridge).balance, nativeFee, "native messaging fee not forwarded");
        assertEq(tokenIn.balanceOf(address(bridge)), AMOUNT_IN, "input not bridged");
        assertEq(address(router).balance, 0, "router retained native");
    }

    function test_Bridge_Native_NoFee() public {
        uint256 amountIn = 1 ether;
        bytes memory callData = abi.encodeCall(MockBridgeTarget.depositNative, ());
        AggregatorRouter.BridgeParams memory p = _nativeParams(amountIn, amountIn, callData);

        vm.deal(user, amountIn);
        vm.prank(user);
        router.executeBridge{value: amountIn}(p);

        assertEq(address(bridge).balance, amountIn, "bridge did not receive native");
        assertEq(address(router).balance, 0, "router retained native");
        assertEq(user.balance, 0, "user not debited");
    }

    function test_Bridge_Native_TakesInputFee() public {
        router.setFee(50, feeRecipient); // 0.5%
        uint256 amountIn = 1 ether;
        uint256 fee = (amountIn * 50) / 10_000;
        uint256 bridgeAmount = amountIn - fee;
        bytes memory callData = abi.encodeCall(MockBridgeTarget.depositNative, ());
        AggregatorRouter.BridgeParams memory p = _nativeParams(amountIn, bridgeAmount, callData);

        vm.deal(user, amountIn);
        vm.prank(user);
        router.executeBridge{value: amountIn}(p);

        assertEq(address(bridge).balance, bridgeAmount, "bridge got wrong native amount");
        assertEq(feeRecipient.balance, fee, "native fee not paid");
        assertEq(address(router).balance, 0, "router retained native");
    }

    // --- refunds ------------------------------------------------------------------------------- //

    function test_Bridge_RefundsUnconsumedInput() public {
        // Bridge pulls LESS than approved; the un-consumed remainder is refunded to the user.
        uint256 pull = 600e18;
        AggregatorRouter.BridgeParams memory p = _erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1);
        p.callData = abi.encodeCall(MockBridgeTarget.depositPartial, (address(tokenIn), pull));

        vm.prank(user);
        router.executeBridge(p);

        assertEq(tokenIn.balanceOf(address(bridge)), pull, "bridge pulled wrong amount");
        assertEq(tokenIn.balanceOf(user), AMOUNT_IN - pull, "remainder not refunded");
        assertEq(tokenIn.balanceOf(address(router)), 0, "router retained remainder");
        assertEq(tokenIn.allowance(address(router), address(bridge)), 0, "approval not reset");
    }

    function test_Bridge_RefundsNativeOverpay() public {
        // Native bridge refunds part of the forwarded ETH; the router returns it to the user.
        uint256 amountIn = 1 ether;
        uint256 keep = 0.7 ether;
        bytes memory callData = abi.encodeCall(MockBridgeTarget.depositNativePartial, (keep));
        AggregatorRouter.BridgeParams memory p = _nativeParams(amountIn, amountIn, callData);

        vm.deal(user, amountIn);
        vm.prank(user);
        router.executeBridge{value: amountIn}(p);

        assertEq(address(bridge).balance, keep, "bridge kept wrong amount");
        assertEq(user.balance, amountIn - keep, "native overpay not refunded");
        assertEq(address(router).balance, 0, "router retained native");
    }

    // --- fee cap ------------------------------------------------------------------------------- //

    function test_RevertWhen_FeeExceedsConfigured() public {
        router.setFee(50, feeRecipient); // cap 0.5% => maxFee 5e18
        uint256 bridgeAmount = AMOUNT_IN - 10e18; // implies a 1% fee > cap

        vm.prank(user);
        vm.expectRevert(AggregatorRouter.BridgeFeeTooHigh.selector);
        router.executeBridge(_erc20Params(AMOUNT_IN, bridgeAmount, block.timestamp + 1));
    }

    function test_RevertWhen_FeeChargedButFeeBpsZero() public {
        // Default feeBps == 0: any bridgeAmount < amountIn implies a fee and must revert.
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.BridgeFeeTooHigh.selector);
        router.executeBridge(_erc20Params(AMOUNT_IN, AMOUNT_IN - 1, block.timestamp + 1));
    }

    // --- guards -------------------------------------------------------------------------------- //

    function test_RevertWhen_DeadlineExpired() public {
        vm.warp(1_000);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.DeadlineExpired.selector);
        router.executeBridge(_erc20Params(AMOUNT_IN, AMOUNT_IN, 999));
    }

    function test_RevertWhen_ZeroAmount() public {
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.ZeroAmount.selector);
        router.executeBridge(_erc20Params(0, 0, block.timestamp + 1));
    }

    function test_RevertWhen_BridgeAmountZero() public {
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.InvalidBridgeAmount.selector);
        router.executeBridge(_erc20Params(AMOUNT_IN, 0, block.timestamp + 1));
    }

    function test_RevertWhen_BridgeAmountExceedsInput() public {
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.InvalidBridgeAmount.selector);
        router.executeBridge(_erc20Params(AMOUNT_IN, AMOUNT_IN + 1, block.timestamp + 1));
    }

    function test_RevertWhen_TargetNotApproved() public {
        router.setTargetApproval(address(bridge), false);
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(AggregatorRouter.TargetNotApproved.selector, address(bridge))
        );
        router.executeBridge(_erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1));
    }

    function test_RevertWhen_AllowanceTargetNotApproved() public {
        address spender = makeAddr("unapprovedSpender");
        AggregatorRouter.BridgeParams memory p = _erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1);
        p.allowanceTarget = spender;
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(AggregatorRouter.TargetNotApproved.selector, spender));
        router.executeBridge(p);
    }

    function test_RevertWhen_TargetIsInputToken() public {
        // Even if a token were mis-allowlisted, it can't be used as the settlement target.
        router.setTargetApproval(address(tokenIn), true);
        AggregatorRouter.BridgeParams memory p = _erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1);
        p.target = address(tokenIn);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.InvalidTarget.selector);
        router.executeBridge(p);
    }

    function test_RevertWhen_NativeValueMismatch() public {
        uint256 amountIn = 1 ether;
        bytes memory callData = abi.encodeCall(MockBridgeTarget.depositNative, ());
        AggregatorRouter.BridgeParams memory p = _nativeParams(amountIn, amountIn, callData);

        vm.deal(user, amountIn);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.InvalidNativeValue.selector);
        router.executeBridge{value: amountIn - 1}(p); // msg.value != amountIn
    }

    function test_RevertWhen_Paused() public {
        router.pause();
        vm.prank(user);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        router.executeBridge(_erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1));
    }

    function test_Reentrancy_IsBlocked() public {
        ReentrantBridgeTarget attacker = new ReentrantBridgeTarget(router);
        router.setTargetApproval(address(attacker), true);

        AggregatorRouter.BridgeParams memory inner = _erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1);
        AggregatorRouter.BridgeParams memory outer = _erc20Params(AMOUNT_IN, AMOUNT_IN, block.timestamp + 1);
        outer.target = address(attacker);
        outer.allowanceTarget = address(attacker);
        outer.callData = abi.encodeCall(ReentrantBridgeTarget.attack, (inner));

        vm.prank(user);
        vm.expectRevert(); // ReentrancyGuard bubbles up through SwapCallFailed
        router.executeBridge(outer);
    }
}
