// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @title ApprovedTargets
/// @notice Per-chain settlement targets + allowance spenders that `AggregatorRouter` allowlists,
///         one set per chain. These are the `target` / `allowanceTarget` addresses the backend's
///         same-chain swap providers return: fynd (Tycho router), OKX (DEX router + approve
///         spender), 0x (AllowanceHolder), Binance (swap contract), and LI.FI (diamond, used for
///         same-chain swaps). Captured live from the running backend on 2026-09-30.
/// @dev    IMPORTANT: provider settlement contracts can be upgraded or rotated. Re-run the
///         collector (`scratchpad`/targets flow) and re-approve on the deployed router if a
///         provider changes address. Bridges do NOT use the router (direct-wallet execution), so no
///         bridge contracts are listed here. The 0x AllowanceHolder and LI.FI diamond share one
///         address across all chains; fynd and OKX differ per chain.
library ApprovedTargets {
    /// @return t The addresses to `setTargetApproval(t[i], true)` on the given chain (empty if the
    ///         chain is unsupported).
    function forChain(uint256 chainId) internal pure returns (address[] memory t) {
        if (chainId == 1) {
            t = new address[](6);
            t[0] = 0x1644D2477f809cc2C71bCCFd6Dc9497E3F83210d; // fynd (Tycho) router
            t[1] = 0x8feAB81D36E7576107D5dE0758c1b839Be31B4F6; // OKX DEX router
            t[2] = 0x40aA958dd87FC8305b97f2BA922CDdCa374bcD7f; // OKX approve spender
            t[3] = 0x0000000000001fF3684f28c67538d4D072C22734; // 0x AllowanceHolder
            t[4] = 0xB44446b0c8E56988c34f7Ff73Ae904982b5FdDA5; // Binance swap
            t[5] = 0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE; // LI.FI diamond
        } else if (chainId == 42161) {
            t = new address[](6);
            t[0] = 0x924F147c50eA59f5180a26031A8b65B2aA1e81Cd; // fynd
            t[1] = 0x09f94b5Fc68e227C323A6FbaE3Bd98C97fD8c849; // OKX DEX router
            t[2] = 0x70cBb871E8f30Fc8Ce23609E9E0Ea87B6b222F58; // OKX approve spender
            t[3] = 0x0000000000001fF3684f28c67538d4D072C22734; // 0x AllowanceHolder
            t[4] = 0xB44446b0c8E56988c34f7Ff73Ae904982b5FdDA5; // Binance swap
            t[5] = 0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE; // LI.FI diamond
        } else if (chainId == 8453) {
            t = new address[](6);
            t[0] = 0xAbA5B53b03eAfaD1C5fc8BD5Fc765fC85Bb3de67; // fynd
            t[1] = 0x67d03631FE51B741C0C00c4E16eb662AC84381df; // OKX DEX router
            t[2] = 0x57df6092665eb6058DE53939612413ff4B09114E; // OKX approve spender
            t[3] = 0x0000000000001fF3684f28c67538d4D072C22734; // 0x AllowanceHolder
            t[4] = 0xB44446b0c8E56988c34f7Ff73Ae904982b5FdDA5; // Binance swap
            t[5] = 0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE; // LI.FI diamond
        } else if (chainId == 56) {
            t = new address[](6);
            t[0] = 0x7f3D12BBaFb8955E51B3ab9588b34c8ad95BDA4e; // fynd
            t[1] = 0x5994814f2C4040b863A0125A45DE152a8c2A4DEc; // OKX DEX router
            t[2] = 0x2c34A2Fb1d0b4f55de51E1d0bDEfaDDce6b7cDD6; // OKX approve spender
            t[3] = 0x0000000000001fF3684f28c67538d4D072C22734; // 0x AllowanceHolder
            t[4] = 0xB44446b0c8E56988c34f7Ff73Ae904982b5FdDA5; // Binance swap
            t[5] = 0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE; // LI.FI diamond
        } else {
            t = new address[](0);
        }
    }
}
