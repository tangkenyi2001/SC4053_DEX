// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Simulates a provider that swaps to/from the native asset, plus a variant that refunds
///         unspent ETH to the caller. Used to exercise the router's native-in / native-out and
///         native-refund paths. Pre-fund with tokenOut / ETH as needed.
contract MockNativeSwapTarget {
    using SafeERC20 for IERC20;

    /// @dev Native in -> ERC20 out. Consumes `spendEth` of the forwarded ETH, refunds the rest to
    ///      the caller (the router), and sends `amountOut` of `tokenOut`.
    function swapEthForToken(uint256 spendEth, address tokenOut, uint256 amountOut) external payable {
        require(msg.value >= spendEth, "not enough eth");
        IERC20(tokenOut).safeTransfer(msg.sender, amountOut);
        uint256 refund = msg.value - spendEth;
        if (refund > 0) {
            (bool ok,) = msg.sender.call{value: refund}("");
            require(ok, "refund failed");
        }
    }

    /// @dev ERC20 in -> native out. Pulls `amountIn` of `tokenIn` and sends back `amountOut` ETH.
    function swapTokenForEth(address tokenIn, uint256 amountIn, uint256 amountOut) external {
        IERC20(tokenIn).safeTransferFrom(msg.sender, address(this), amountIn);
        (bool ok,) = msg.sender.call{value: amountOut}("");
        require(ok, "eth out failed");
    }

    receive() external payable {}
}
