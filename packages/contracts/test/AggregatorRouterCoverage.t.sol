// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {AggregatorRouter} from "../src/AggregatorRouter.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {MockSwapTarget} from "../src/mocks/MockSwapTarget.sol";
import {MockBridgeTarget} from "../src/mocks/MockBridgeTarget.sol";

/// @notice Targeted negative tests for the last uncovered revert branches: zero-address allowlisting,
///         the allowanceTarget allowlist check on `executeSwap`, native-value mismatches on both the
///         swap and bridge paths, and a failing native transfer (`NativeTransferFailed`).
contract AggregatorRouterCoverageTest is Test {
    AggregatorRouter router;
    MockERC20 tokenIn;
    MockERC20 tokenOut;
    MockSwapTarget target;
    MockBridgeTarget bridge;

    address owner = address(this);
    address user = makeAddr("user");

    address constant NATIVE = 0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE;
    uint256 constant AMOUNT_IN = 1_000e18;
    uint256 constant AMOUNT_OUT = 990e18;

    function setUp() public {
        router = new AggregatorRouter(owner);
        tokenIn = new MockERC20("In", "IN");
        tokenOut = new MockERC20("Out", "OUT");
        target = new MockSwapTarget();
        bridge = new MockBridgeTarget();

        router.setTargetApproval(address(target), true);
        router.setTargetApproval(address(bridge), true);

        tokenOut.mint(address(target), 1_000_000e18);
        tokenIn.mint(user, AMOUNT_IN);
        vm.prank(user);
        tokenIn.approve(address(router), type(uint256).max);
    }

    function _swapParams() internal view returns (AggregatorRouter.SwapParams memory) {
        return AggregatorRouter.SwapParams({
            tokenIn: address(tokenIn),
            amountIn: AMOUNT_IN,
            tokenOut: address(tokenOut),
            minOut: 0,
            target: address(target),
            allowanceTarget: address(target),
            callData: abi.encodeCall(MockSwapTarget.swap, (address(tokenIn), AMOUNT_IN, address(tokenOut), AMOUNT_OUT)),
            value: 0,
            deadline: block.timestamp + 1
        });
    }

    // --- setTargetApproval zero address (line 170) --------------------------------------------- //

    function test_RevertWhen_SetTargetApprovalZeroAddress() public {
        vm.expectRevert(AggregatorRouter.ZeroAddress.selector);
        router.setTargetApproval(address(0), true);
    }

    // --- executeSwap: allowanceTarget not on allowlist (lines 230-231) ------------------------- //

    function test_RevertWhen_SwapAllowanceTargetNotApproved() public {
        AggregatorRouter.SwapParams memory p = _swapParams();
        // target is approved, but a distinct allowanceTarget is not.
        p.allowanceTarget = makeAddr("unapprovedSpender");
        vm.prank(user);
        vm.expectRevert(
            abi.encodeWithSelector(AggregatorRouter.TargetNotApproved.selector, p.allowanceTarget)
        );
        router.executeSwap(p);
    }

    // --- executeSwap: native input value mismatch in _pullInput (line 379) --------------------- //

    function test_RevertWhen_SwapNativeValueMismatch() public {
        AggregatorRouter.SwapParams memory p = _swapParams();
        p.tokenIn = NATIVE;
        p.allowanceTarget = address(0); // native needs no approval
        p.value = 0;
        vm.deal(user, 1 ether);
        vm.prank(user);
        // amountIn is AMOUNT_IN but only 0.5 ether is sent -> msg.value != amountIn.
        vm.expectRevert(AggregatorRouter.InvalidNativeValue.selector);
        router.executeSwap{value: 0.5 ether}(p);
    }

    // --- executeBridge: ERC20 input with a stray msg.value (line 330) -------------------------- //

    function test_RevertWhen_BridgeErc20NativeValueMismatch() public {
        AggregatorRouter.BridgeParams memory p = AggregatorRouter.BridgeParams({
            tokenIn: address(tokenIn),
            amountIn: AMOUNT_IN,
            bridgeAmount: AMOUNT_IN,
            target: address(bridge),
            allowanceTarget: address(bridge),
            callData: abi.encodeCall(MockBridgeTarget.deposit, (address(tokenIn), AMOUNT_IN)),
            value: 0, // expects no native, but we send some
            deadline: block.timestamp + 1,
            toChainId: 42161,
            tokenOut: address(0)
        });
        vm.deal(user, 1 ether);
        vm.prank(user);
        vm.expectRevert(AggregatorRouter.InvalidNativeValue.selector);
        router.executeBridge{value: 1 ether}(p);
    }

    // --- _sendNative failure -> NativeTransferFailed (line 425) -------------------------------- //

    function test_RevertWhen_NativeTransferFails() public {
        // MockERC20 has no payable receive/fallback, so sending ETH to it fails.
        vm.deal(address(router), 1 ether);
        vm.expectRevert(AggregatorRouter.NativeTransferFailed.selector);
        router.rescue(NATIVE, address(tokenOut), 1 ether);
    }
}
