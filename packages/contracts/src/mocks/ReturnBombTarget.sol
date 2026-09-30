// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @notice Malicious-but-allowlisted target that reverts with a very large returndata payload, to
///         prove the router bounds the revert data it copies (returndata-bomb griefing defense).
contract ReturnBombTarget {
    /// @dev Reverts returning `size` bytes of returndata.
    fallback() external payable {
        uint256 size = 100_000;
        assembly {
            let ptr := mload(0x40)
            // fill is implicit-zero; just return a huge revert payload
            revert(ptr, size)
        }
    }
}
