// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {AggregatorRouter} from "../src/AggregatorRouter.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockSwapTarget} from "../src/mocks/MockSwapTarget.sol";
import {MockFeeOnTransferERC20} from "../src/mocks/MockFeeOnTransferERC20.sol";
import {MockNativeSwapTarget} from "../src/mocks/MockNativeSwapTarget.sol";
import {ReturnBombTarget} from "../src/mocks/ReturnBombTarget.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

/// @notice Hardening / edge-case coverage for AggregatorRouter: input validation, native handling
///         and refunds, fee-on-transfer tokens, rescue, pause, returndata-bomb bounding, and the
///         two-step ownership handover.
contract AggregatorRouterHardeningTest is Test {
    AggregatorRouter router;
    MockERC20 tokenIn;
    MockERC20 tokenOut;
    MockSwapTarget target;

    address owner = address(this);
    address user = makeAddr("user");
    address feeRecipient = makeAddr("feeRecipient");

    address constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;
    uint256 constant AMOUNT_IN = 1_000e18;
    uint256 constant AMOUNT_OUT = 990e18;

    function setUp() public {
        router = new AggregatorRouter(owner);
        tokenIn = new MockERC20("In", "IN");
        tokenOut = new MockERC20("Out", "OUT");
        target = new MockSwapTarget();
        router.setTargetApproval(address(target), true);

        tokenOut.mint(address(target), 1_000_000e18);
        tokenIn.mint(user, AMOUNT_IN);
        vm.prank(user);
        tokenIn.approve(address(router), type(uint256).max);
    }

    function _erc20Params(uint256 minOut) internal view returns (AggregatorRouter.SwapParams memory) {
        return AggregatorRouter.SwapParams({
            tokenIn: address(tokenIn),
            amountIn: AMOUNT_IN,
            tokenOut: address(tokenOut),
            minOut: minOut,
            target: address(target),
            allowanceTarget: address(target),
            callData: abi.encodeCall(MockSwapTarget.swap, (address(tokenIn), AMOUNT_IN, address(tokenOut), AMOUNT_OUT)),
            value: 0,
            deadline: block.timestamp + 1
        });
    }

    // --------------------------------------------------------------------- //
    // Input validation                                                      //
    // --------------------------------------------------------------------- //

    function test_RevertWhen_ZeroAmount() public {
        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        p.amountIn = 0;
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.ZeroAmount.selector);
        router.executeSwap(p);
    }

    function test_RevertWhen_IdenticalTokens() public {
        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        p.tokenOut = address(tokenIn);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.IdenticalTokens.selector);
        router.executeSwap(p);
    }

    function test_RevertWhen_TargetEqualsTokenIn() public {
        // Even if a token were mistakenly allowlisted, it can't be used as the settlement target.
        router.setTargetApproval(address(tokenIn), true);
        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        p.target = address(tokenIn);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.InvalidTarget.selector);
        router.executeSwap(p);
    }

    function test_RevertWhen_AllowanceTargetEqualsTokenIn() public {
        router.setTargetApproval(address(tokenIn), true);
        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        p.allowanceTarget = address(tokenIn);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.InvalidTarget.selector);
        router.executeSwap(p);
    }

    // --------------------------------------------------------------------- //
    // Dust refund / partial fill                                            //
    // --------------------------------------------------------------------- //

    function test_DustRefund_PartialFill() public {
        // Target only consumes 600e18 of the 1000e18 approved; the rest must be refunded.
        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        uint256 consumed = 600e18;
        p.callData = abi.encodeCall(MockSwapTarget.swap, (address(tokenIn), consumed, address(tokenOut), AMOUNT_OUT));

        vm.prank(user);
        router.executeSwap(p);

        assertEq(tokenIn.balanceOf(user), AMOUNT_IN - consumed, "unspent input not refunded");
        assertEq(tokenIn.balanceOf(address(router)), 0, "router retained input");
        assertEq(tokenIn.allowance(address(router), address(target)), 0, "residual approval");
    }

    // --------------------------------------------------------------------- //
    // Fee-on-transfer tokens                                                //
    // --------------------------------------------------------------------- //

    function test_FeeOnTransferInput_RefundsRemainderNoDustStuck() public {
        MockFeeOnTransferERC20 fotIn = new MockFeeOnTransferERC20("FoT", "FOT", 100); // 1%
        fotIn.mint(user, AMOUNT_IN);
        vm.prank(user);
        fotIn.approve(address(router), type(uint256).max);

        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        p.tokenIn = address(fotIn);
        // Router receives ~990e18 after the 1% transfer fee; have the target pull only part of it.
        uint256 consumed = 400e18;
        p.callData = abi.encodeCall(MockSwapTarget.swap, (address(fotIn), consumed, address(tokenOut), AMOUNT_OUT));

        vm.prank(user);
        uint256 out = router.executeSwap(p);

        assertEq(out, AMOUNT_OUT, "output wrong");
        assertEq(fotIn.balanceOf(address(router)), 0, "FoT input dust stuck in router");
        assertEq(fotIn.allowance(address(router), address(target)), 0, "residual approval");
    }

    function test_FeeOnTransferOutput_MeasuredByBalanceDelta() public {
        MockFeeOnTransferERC20 fotOut = new MockFeeOnTransferERC20("FoTOut", "FOTO", 100); // 1%
        fotOut.mint(address(target), 1_000_000e18);

        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        p.tokenOut = address(fotOut);
        p.callData = abi.encodeCall(MockSwapTarget.swap, (address(tokenIn), AMOUNT_IN, address(fotOut), AMOUNT_OUT));

        // Router receives AMOUNT_OUT minus the 1% transfer fee; that delta is the enforced output.
        uint256 expectedReceived = AMOUNT_OUT - (AMOUNT_OUT / 100);
        p.minOut = expectedReceived;

        vm.prank(user);
        uint256 out = router.executeSwap(p);

        assertEq(out, expectedReceived, "received not measured by balance delta");
        assertEq(fotOut.balanceOf(address(router)), 0, "router retained output");
    }

    function test_RevertWhen_FeeOnTransferOutput_BelowMinOut() public {
        MockFeeOnTransferERC20 fotOut = new MockFeeOnTransferERC20("FoTOut", "FOTO", 100);
        fotOut.mint(address(target), 1_000_000e18);

        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        p.tokenOut = address(fotOut);
        p.callData = abi.encodeCall(MockSwapTarget.swap, (address(tokenIn), AMOUNT_IN, address(fotOut), AMOUNT_OUT));
        p.minOut = AMOUNT_OUT; // naive caller expecting gross; the FoT fee makes the delta fall short

        uint256 expectedReceived = AMOUNT_OUT - (AMOUNT_OUT / 100);
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(AggregatorRouter.InsufficientOutput.selector, expectedReceived, AMOUNT_OUT)
        );
        router.executeSwap(p);
    }

    // --------------------------------------------------------------------- //
    // Native handling & refunds                                             //
    // --------------------------------------------------------------------- //

    function test_NativeIn_RefundsUnforwardedAndProviderRefund() public {
        MockNativeSwapTarget nativeTarget = new MockNativeSwapTarget();
        router.setTargetApproval(address(nativeTarget), true);
        tokenOut.mint(address(nativeTarget), 1_000_000e18);

        uint256 amountIn = 1 ether;
        uint256 forwardValue = 0.8 ether; // 0.2 stays in the router (unforwarded)
        uint256 spendEth = 0.5 ether; // target refunds 0.3 back to the router
        vm.deal(user, 10 ether);

        AggregatorRouter.SwapParams memory p = AggregatorRouter.SwapParams({
            tokenIn: NATIVE,
            amountIn: amountIn,
            tokenOut: address(tokenOut),
            minOut: AMOUNT_OUT,
            target: address(nativeTarget),
            allowanceTarget: address(0), // native input needs no approval
            callData: abi.encodeCall(MockNativeSwapTarget.swapEthForToken, (spendEth, address(tokenOut), AMOUNT_OUT)),
            value: forwardValue,
            deadline: block.timestamp + 1
        });

        vm.prank(user);
        uint256 out = router.executeSwap{value: amountIn}(p);

        assertEq(out, AMOUNT_OUT, "wrong output");
        assertEq(tokenOut.balanceOf(user), AMOUNT_OUT, "user did not receive output");
        // Only spendEth (0.5) should leave the user; the rest is refunded.
        assertEq(user.balance, 10 ether - spendEth, "unspent native not refunded");
        assertEq(address(router).balance, 0, "router retained native");
    }

    function test_NativeOut_Swap() public {
        MockNativeSwapTarget nativeTarget = new MockNativeSwapTarget();
        router.setTargetApproval(address(nativeTarget), true);
        vm.deal(address(nativeTarget), 100 ether);

        uint256 amountOutEth = 2 ether;
        AggregatorRouter.SwapParams memory p = AggregatorRouter.SwapParams({
            tokenIn: address(tokenIn),
            amountIn: AMOUNT_IN,
            tokenOut: NATIVE,
            minOut: amountOutEth,
            target: address(nativeTarget),
            allowanceTarget: address(nativeTarget),
            callData: abi.encodeCall(MockNativeSwapTarget.swapTokenForEth, (address(tokenIn), AMOUNT_IN, amountOutEth)),
            value: 0,
            deadline: block.timestamp + 1
        });

        uint256 balBefore = user.balance;
        vm.prank(user);
        uint256 out = router.executeSwap(p);

        assertEq(out, amountOutEth, "wrong native output");
        assertEq(user.balance - balBefore, amountOutEth, "user did not receive ETH");
        assertEq(address(router).balance, 0, "router retained native");
        assertEq(tokenIn.balanceOf(user), 0, "input not taken");
    }

    function test_RevertWhen_NativeValueMismatch() public {
        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        // ERC20 input but msg.value != p.value.
        vm.deal(user, 1 ether);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.InvalidNativeValue.selector);
        router.executeSwap{value: 1 ether}(p);
    }

    // --------------------------------------------------------------------- //
    // Returndata-bomb defense                                               //
    // --------------------------------------------------------------------- //

    function test_ReturnBomb_IsBounded() public {
        ReturnBombTarget bomb = new ReturnBombTarget();
        router.setTargetApproval(address(bomb), true);

        AggregatorRouter.SwapParams memory p = _erc20Params(0);
        p.target = address(bomb);
        p.allowanceTarget = address(bomb);

        vm.prank(user);
        (bool ok, bytes memory ret) = address(router).call(abi.encodeCall(AggregatorRouter.executeSwap, (p)));
        assertFalse(ok, "should revert");
        // The 100_000-byte bomb must be trimmed: SwapCallFailed(bytes) with <= 256 bytes of data
        // encodes to well under 1 KB, versus ~100 KB if unbounded.
        assertLt(ret.length, 1_000, "returndata not bounded");
        assertEq(bytes4(ret), AggregatorRouter.SwapCallFailed.selector, "wrong error");
    }

    // --------------------------------------------------------------------- //
    // Rescue                                                                //
    // --------------------------------------------------------------------- //

    function test_Rescue_ERC20() public {
        tokenOut.mint(address(router), 5e18);
        router.rescue(address(tokenOut), owner, 5e18);
        assertEq(tokenOut.balanceOf(owner), 5e18);
    }

    function test_Rescue_ETH() public {
        vm.deal(address(router), 3 ether);
        address to = makeAddr("rescueTo");
        router.rescue(NATIVE, to, 3 ether);
        assertEq(to.balance, 3 ether);
    }

    function test_Rescue_OnlyOwner() public {
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, user));
        router.rescue(address(tokenOut), user, 0);
    }

    function test_Rescue_RejectsZeroTo() public {
        vm.expectRevert(AggregatorRouter.ZeroAddress.selector);
        router.rescue(NATIVE, address(0), 1);
    }

    // --------------------------------------------------------------------- //
    // Pause                                                                 //
    // --------------------------------------------------------------------- //

    function test_Pause_BlocksSwapThenUnpauseAllows() public {
        router.pause();
        vm.prank(user);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        router.executeSwap(_erc20Params(AMOUNT_OUT));

        router.unpause();
        vm.prank(user);
        uint256 out = router.executeSwap(_erc20Params(AMOUNT_OUT));
        assertEq(out, AMOUNT_OUT);
    }

    function test_Pause_OnlyOwner() public {
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, user));
        router.pause();
    }

    // --------------------------------------------------------------------- //
    // Fee edge cases                                                        //
    // --------------------------------------------------------------------- //

    function test_SetFee_RejectsRecipientZeroWhenNonZeroFee() public {
        vm.expectRevert(AggregatorRouter.ZeroAddress.selector);
        router.setFee(10, address(0));
    }

    function test_SetFee_AllowsZeroRecipientWhenZeroFee() public {
        router.setFee(0, address(0));
        (uint16 f) = router.feeBps();
        assertEq(f, 0);
    }

    function test_Fee_RoundsDownInFavorOfUser() public {
        router.setFee(1, feeRecipient); // 0.01%
        // AMOUNT_OUT * 1 / 10_000 = 0.099e18, integer division floors.
        uint256 expectedFee = (AMOUNT_OUT * 1) / 10_000;
        vm.prank(user);
        uint256 out = router.executeSwap(_erc20Params(0));
        assertEq(out, AMOUNT_OUT - expectedFee);
        assertEq(tokenOut.balanceOf(feeRecipient), expectedFee);
    }

    // --------------------------------------------------------------------- //
    // Two-step ownership                                                    //
    // --------------------------------------------------------------------- //

    function test_Ownable2Step_Handover() public {
        address newOwner = makeAddr("newOwner");
        router.transferOwnership(newOwner);
        // Ownership does NOT change until accepted.
        assertEq(router.owner(), owner, "ownership changed prematurely");
        assertEq(router.pendingOwner(), newOwner, "pending owner not set");

        vm.prank(newOwner);
        router.acceptOwnership();
        assertEq(router.owner(), newOwner, "ownership not transferred");
    }
}
