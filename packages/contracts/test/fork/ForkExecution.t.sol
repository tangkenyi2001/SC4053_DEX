// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {AggregatorRouter} from "../../src/AggregatorRouter.sol";

interface IUniswapV2Router {
    function swapExactTokensForTokens(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);

    function getAmountsOut(uint256 amountIn, address[] calldata path)
        external
        view
        returns (uint256[] memory amounts);
}

/// @notice End-to-end fork test: proves the router settles REAL provider calldata against live
///         mainnet state. Here the "provider" is Uniswap V2; the backend would supply exactly this
///         `(target, callData)`. Skips automatically when RPC_URL is not configured.
///
/// Run:  RPC_URL=https://... forge test --match-path 'test/fork/*' -vvv
contract ForkExecutionTest is Test {
    address constant WETH = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2;
    address constant DAI = 0x6B175474E89094C44Da98b954EedeAC495271d0F;
    address constant UNIV2_ROUTER = 0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D;

    AggregatorRouter router;
    address user = makeAddr("user");

    function setUp() public {
        string memory rpc = vm.envOr("RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        uint256 forkBlock = vm.envOr("FORK_BLOCK", uint256(0));
        if (forkBlock == 0) {
            vm.createSelectFork(rpc);
        } else {
            vm.createSelectFork(rpc, forkBlock);
        }

        router = new AggregatorRouter(address(this));
        router.setTargetApproval(UNIV2_ROUTER, true);
    }

    function test_ExecuteRealUniswapV2Swap() public {
        uint256 amountIn = 1 ether;

        address[] memory path = new address[](2);
        path[0] = WETH;
        path[1] = DAI;

        uint256 expectedOut = IUniswapV2Router(UNIV2_ROUTER).getAmountsOut(amountIn, path)[1];
        uint256 minOut = (expectedOut * 995) / 1000; // 0.5% slippage

        // The backend would build exactly this calldata. Note: `to` is the router, so the router
        // receives the output and can enforce minOut via its balance delta.
        bytes memory callData = abi.encodeCall(
            IUniswapV2Router.swapExactTokensForTokens,
            (amountIn, minOut, path, address(router), block.timestamp + 300)
        );

        deal(WETH, user, amountIn);
        vm.startPrank(user);
        IERC20(WETH).approve(address(router), amountIn);

        uint256 out = router.executeSwap(
            AggregatorRouter.SwapParams({
                tokenIn: WETH,
                amountIn: amountIn,
                tokenOut: DAI,
                minOut: minOut,
                target: UNIV2_ROUTER,
                allowanceTarget: UNIV2_ROUTER,
                callData: callData,
                value: 0,
                deadline: block.timestamp + 300
            })
        );
        vm.stopPrank();

        assertGe(out, minOut, "settled below minOut");
        assertEq(IERC20(DAI).balanceOf(user), out, "user did not receive output");
        assertEq(IERC20(DAI).balanceOf(address(router)), 0, "router retained output");
    }

    /// @notice The reverse direction (DAI -> WETH) settles identically — the router is
    ///         direction-agnostic, it just measures the tokenOut balance delta. Proves swaps work
    ///         both ways end-to-end (mirrors the app's WETH<->USDC round trip).
    function test_ExecuteRealUniswapV2Swap_Reverse() public {
        uint256 amountIn = 5_000e18; // 5000 DAI

        address[] memory path = new address[](2);
        path[0] = DAI;
        path[1] = WETH;

        uint256 expectedOut = IUniswapV2Router(UNIV2_ROUTER).getAmountsOut(amountIn, path)[1];
        uint256 minOut = (expectedOut * 995) / 1000;

        bytes memory callData = abi.encodeCall(
            IUniswapV2Router.swapExactTokensForTokens,
            (amountIn, minOut, path, address(router), block.timestamp + 300)
        );

        deal(DAI, user, amountIn);
        vm.startPrank(user);
        IERC20(DAI).approve(address(router), amountIn);

        uint256 out = router.executeSwap(
            AggregatorRouter.SwapParams({
                tokenIn: DAI,
                amountIn: amountIn,
                tokenOut: WETH,
                minOut: minOut,
                target: UNIV2_ROUTER,
                allowanceTarget: UNIV2_ROUTER,
                callData: callData,
                value: 0,
                deadline: block.timestamp + 300
            })
        );
        vm.stopPrank();

        assertGe(out, minOut, "reverse settled below minOut");
        assertEq(IERC20(WETH).balanceOf(user), out, "user did not receive reverse output");
        assertEq(IERC20(WETH).balanceOf(address(router)), 0, "router retained reverse output");
    }
}
