// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Simulates a provider's swap contract for unit tests. Pulls `amountIn` of `tokenIn` from
///         the caller (via the approval the router grants) and sends back `amountOut` of `tokenOut`.
///         Pre-fund this contract with `tokenOut` so it can pay out.
contract MockSwapTarget {
    using SafeERC20 for IERC20;

    /// @dev The calldata the router forwards is an ABI-encoded call to this function.
    function swap(address tokenIn, uint256 amountIn, address tokenOut, uint256 amountOut) external {
        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        IERC20(tokenOut).safeTransfer(msg.sender, amountOut);
    }
}
