// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {AggregatorRouter} from "../src/AggregatorRouter.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockSwapTarget} from "../src/mocks/MockSwapTarget.sol";
import {ReentrantSwapTarget} from "../src/mocks/ReentrantSwapTarget.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

contract AggregatorRouterTest is Test {
    AggregatorRouter router;
    MockERC20 tokenIn;
    MockERC20 tokenOut;
    MockSwapTarget target;

    address owner = address(this);
    address user = makeAddr("user");
    address feeRecipient = makeAddr("feeRecipient");

    uint256 constant AMOUNT_IN = 1_000e18;
    uint256 constant AMOUNT_OUT = 990e18;

    function setUp() public {
        router = new AggregatorRouter(owner);
        tokenIn = new MockERC20("In", "IN");
        tokenOut = new MockERC20("Out", "OUT");
        target = new MockSwapTarget();

        router.setTargetApproval(address(target), true);

        // Fund the target so it can pay out tokenOut, and the user so they can swap.
        tokenOut.mint(address(target), 1_000_000e18);
        tokenIn.mint(user, AMOUNT_IN);

        vm.prank(user);
        tokenIn.approve(address(router), type(uint256).max);
    }

    function _params(uint256 minOut, uint256 deadline)
        internal
        view
        returns (AggregatorRouter.SwapParams memory)
    {
        bytes memory callData = abi.encodeCall(
            MockSwapTarget.swap, (address(tokenIn), AMOUNT_IN, address(tokenOut), AMOUNT_OUT)
        );
        return AggregatorRouter.SwapParams({
            tokenIn: address(tokenIn),
            amountIn: AMOUNT_IN,
            tokenOut: address(tokenOut),
            minOut: minOut,
            target: address(target),
            allowanceTarget: address(target),
            callData: callData,
            value: 0,
            deadline: deadline
        });
    }

    function test_HappyPath() public {
        vm.prank(user);
        uint256 out = router.executeSwap(_params(AMOUNT_OUT, block.timestamp + 1));

        assertEq(out, AMOUNT_OUT);
        assertEq(tokenOut.balanceOf(user), AMOUNT_OUT);
        assertEq(tokenIn.balanceOf(user), 0);
        // Router keeps no residual balances or approvals.
        assertEq(tokenOut.balanceOf(address(router)), 0);
        assertEq(tokenIn.allowance(address(router), address(target)), 0);
    }

    function test_RevertWhen_DeadlineExpired() public {
        vm.warp(1_000);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.DeadlineExpired.selector);
        router.executeSwap(_params(AMOUNT_OUT, 999));
    }

    function test_RevertWhen_TargetNotApproved() public {
        router.setTargetApproval(address(target), false);
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(AggregatorRouter.TargetNotApproved.selector, address(target))
        );
        router.executeSwap(_params(AMOUNT_OUT, block.timestamp + 1));
    }

    function test_RevertWhen_InsufficientOutput() public {
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(
                AggregatorRouter.InsufficientOutput.selector, AMOUNT_OUT, AMOUNT_OUT + 1
            )
        );
        router.executeSwap(_params(AMOUNT_OUT + 1, block.timestamp + 1));
    }

    function test_Fee_IsTakenAndForwarded() public {
        router.setFee(50, feeRecipient); // 0.5%
        uint256 expectedFee = (AMOUNT_OUT * 50) / 10_000;

        vm.prank(user);
        uint256 out = router.executeSwap(_params(0, block.timestamp + 1));

        assertEq(out, AMOUNT_OUT - expectedFee);
        assertEq(tokenOut.balanceOf(feeRecipient), expectedFee);
        assertEq(tokenOut.balanceOf(user), AMOUNT_OUT - expectedFee);
    }

    function test_AccessControl_OnlyOwnerSetsTarget() public {
        vm.prank(user);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, user));
        router.setTargetApproval(address(0xBEEF), true);
    }

    function test_SetFee_RejectsAboveCap() public {
        vm.expectRevert("fee too high");
        router.setFee(101, feeRecipient);
    }

    function test_Reentrancy_IsBlocked() public {
        ReentrantSwapTarget attacker = new ReentrantSwapTarget(router);
        router.setTargetApproval(address(attacker), true);

        AggregatorRouter.SwapParams memory inner = _params(0, block.timestamp + 1);
        AggregatorRouter.SwapParams memory outer = _params(0, block.timestamp + 1);
        outer.target = address(attacker);
        outer.allowanceTarget = address(attacker);
        outer.callData = abi.encodeCall(ReentrantSwapTarget.attack, (inner));

        vm.prank(user);
        vm.expectRevert(); // ReentrancyGuard bubbles up through SwapCallFailed
        router.executeSwap(outer);
    }
}
