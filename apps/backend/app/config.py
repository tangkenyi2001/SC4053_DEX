"""Application settings, loaded from environment / .env.

See the repo-root ``.env.example`` for the full list of variables.
"""

from __future__ import annotations

from functools import lru_cache

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

# Fynd hosted API uses a chain *name* path segment (…/v1/{chain}/…), not the numeric id.
# https://docs.fynd.xyz — extend as more chains are enabled.
FYND_CHAIN_NAMES: dict[int, str] = {
    1: "ethereum",
    8453: "base",
    130: "unichain",
    42161: "arbitrum",
    137: "polygon",
    56: "bsc",
}

# EIP-7528 native-asset sentinel — matches the frontend's NATIVE_ADDRESS and AggregatorRouter.NATIVE.
# A token_in/token_out with this address means native ETH/BNB, not an ERC-20 contract.
NATIVE_ADDRESS = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE"

# Wrapped native gas token per chain (WETH on 1/42161/8453, WBNB on 56). Used for gas-price
# normalization (pricing.py) — the on-chain quoter only understands ERC-20 pools.
WRAPPED_NATIVE: dict[int, str] = {
    1: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",  # WETH
    42161: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",  # WETH (Arbitrum)
    8453: "0x4200000000000000000000000000000000000006",  # WETH (Base)
    56: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",  # WBNB
}

# Per-chain keyless public JSON-RPC endpoints. Used by the gas oracle (eth_gasPrice) and the
# on-chain native->token_out price quoter. The user's own RPC_URL (which may carry an API key) is
# tried first, but only for its own chain — a mainnet key can't read Arbitrum/Base/BSC gas.
DEFAULT_RPC_URLS: dict[int, str] = {
    1: "https://ethereum-rpc.publicnode.com",
    42161: "https://arbitrum-one-rpc.publicnode.com",
    8453: "https://base-rpc.publicnode.com",
    56: "https://bsc-rpc.publicnode.com",
}

# Router-executable settlement targets per chain — the exact `target` addresses a swap can be settled
# against through AggregatorRouter. MUST mirror packages/contracts/script/ApprovedTargets.sol
# (fynd / OKX router+spender / 0x AllowanceHolder / Binance / LI.FI). A quote whose target isn't here
# can't go through the router — e.g. 0x settles WETH<->ETH via the WETH contract, which is neither
# allowlisted nor allowed (target == token) — so the solver drops it. Lowercased for comparison.
APPROVED_TARGETS: dict[int, set[str]] = {
    1: {
        "0x1644d2477f809cc2c71bccfd6dc9497e3f83210d", "0x8feab81d36e7576107d5de0758c1b839be31b4f6",
        "0x40aa958dd87fc8305b97f2ba922cddca374bcd7f", "0x0000000000001ff3684f28c67538d4d072c22734",
        "0xb44446b0c8e56988c34f7ff73ae904982b5fdda5", "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae",
    },
    42161: {
        "0x924f147c50ea59f5180a26031a8b65b2aa1e81cd", "0x09f94b5fc68e227c323a6fbae3bd98c97fd8c849",
        "0x70cbb871e8f30fc8ce23609e9e0ea87b6b222f58", "0x0000000000001ff3684f28c67538d4d072c22734",
        "0xb44446b0c8e56988c34f7ff73ae904982b5fdda5", "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae",
    },
    8453: {
        "0xaba5b53b03eafad1c5fc8bd5fc765fc85bb3de67", "0x67d03631fe51b741c0c00c4e16eb662ac84381df",
        "0x57df6092665eb6058de53939612413ff4b09114e", "0x0000000000001ff3684f28c67538d4d072c22734",
        "0xb44446b0c8e56988c34f7ff73ae904982b5fdda5", "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae",
    },
    56: {
        "0x7f3d12bbafb8955e51b3ab9588b34c8ad95bda4e", "0x5994814f2c4040b863a0125a45de152a8c2a4dec",
        "0x2c34a2fb1d0b4f55de51e1d0bdefaddce6b7cdd6", "0x0000000000001ff3684f28c67538d4d072c22734",
        "0xb44446b0c8e56988c34f7ff73ae904982b5fdda5", "0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae",
    },
}


class Settings(BaseSettings):
    # Read the shared .env at the repo root (two levels up from apps/backend).
    model_config = SettingsConfigDict(
        env_file=("../../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        populate_by_name=True,
    )

    # Chain / RPC
    chain_id: int = 1
    rpc_url: str = "https://eth-mainnet.g.alchemy.com/v2/YOUR_KEY"
    # Keyless public fallback for reading the gas price when rpc_url has no valid key.
    gas_price_rpc_url: str = "https://ethereum-rpc.publicnode.com"

    @property
    def gas_price_rpc_urls(self) -> list[str]:
        """Preferred RPC first, keyless public node as fallback (default chain only)."""
        return [self.rpc_url, self.gas_price_rpc_url]

    def rpc_urls_for(self, chain_id: int) -> list[str]:
        """RPC endpoints to try for a chain, in order: the user's keyed RPC (only for the chain it
        belongs to), then that chain's keyless public node. The gas oracle tolerates empty or
        placeholder URLs by skipping to the next, so a stale mainnet RPC never leaks to an L2."""
        urls: list[str] = []
        if chain_id == self.chain_id and self.rpc_url:
            urls.append(self.rpc_url)
        public = DEFAULT_RPC_URLS.get(chain_id)
        if public and public not in urls:
            urls.append(public)
        return urls

    # Per-chain deployed AggregatorRouter addresses (mirror of the frontend's VITE_ROUTER_<id>).
    # A router lets both same-chain swaps AND cross-chain bridges settle through our contract; a chain
    # without one falls back to direct-wallet execution. `aggregator_router_address` is the legacy
    # single-address setting, honored as the default chain's router when its per-chain slot is empty.
    router_1: str = ""
    router_42161: str = ""
    router_8453: str = ""
    router_56: str = ""

    def router_addresses(self) -> dict[int, str]:
        """Configured routers, keyed by chain id (empty values dropped)."""
        m = {1: self.router_1, 42161: self.router_42161, 8453: self.router_8453, 56: self.router_56}
        # Legacy fallback: the single-address setting is the default chain's router if not set above.
        if self.aggregator_router_address and not m.get(self.chain_id):
            m[self.chain_id] = self.aggregator_router_address
        return {cid: addr for cid, addr in m.items() if addr}

    def router_address_for(self, chain_id: int) -> str:
        """Deployed AggregatorRouter for a chain — the custody/sender address adapters encode into
        provider calldata (swaps) and bridge calldata (cross-chain). Empty if none is configured for
        the chain, in which case the caller falls back to direct execution from the taker's wallet."""
        return self.router_addresses().get(chain_id, "")

    # Protocol fee taken on the INPUT token for bridges routed through our AggregatorRouter, in basis
    # points. MUST NOT exceed the deployed router's `feeBps` (the contract caps it and would revert).
    # Bridges fee the input because the output lands on another chain, unreachable on the source side.
    router_fee_bps: int = 0

    # Internal router (fynd). Hosted API by default; point fynd_base_url at http://localhost:3000
    # (and clear fynd_api_key) to use a self-hosted `fynd serve` instance instead.
    fynd_base_url: str = "https://fynd-api.propellerheads.xyz"
    # The Fynd key doubles as the Tycho key; accept either env name.
    fynd_api_key: str = Field(
        default="", validation_alias=AliasChoices("FYND_API_KEY", "TYCHO_API_KEY")
    )
    # Address whose tokens Fynd's router pulls (transfer_from). When executing through our
    # AggregatorRouter, this must be the router's address; for direct execution it is the taker.
    aggregator_router_address: str = ""

    @property
    def fynd_chain(self) -> str:
        return FYND_CHAIN_NAMES.get(self.chain_id, "ethereum")

    # External aggregator APIs
    okx_api_url: str = "https://web3.okx.com"
    okx_api_key: str = ""
    okx_api_secret: str = ""
    okx_api_passphrase: str = ""

    # 0x Swap API v2 (allowance-holder flow)
    zerox_api_url: str = "https://api.0x.org"
    zerox_api_key: str = ""

    # Binance Web3 Wallet API (base already includes the /build prefix used in signing)
    binance_api_url: str = "https://web3.binance.com/build"
    binance_api_key: str = ""
    binance_api_secret: str = ""
    binance_vendor: str = ""

    # LI.FI (keyless works; key raises rate limits)
    lifi_api_url: str = "https://li.quest"
    lifi_api_key: str = ""
    lifi_integrator: str = "sc4053-dex"
    # Bridges to exclude from LI.FI routing (comma-separated tool keys). Empty = allow all (Relay is
    # re-enabled because it is usually the cheapest, and the earlier bridge reverts traced mainly to
    # the native-"Max" gas-reserve bug, now fixed). Caveat: Relay ("relaydepository") settles via an
    # off-chain relayer whose quote is signed for a short window, so if the wallet delays broadcast
    # (e.g. MetaMask Smart Transactions re-simulate before inclusion) a Relay deposit can still revert
    # where Across — which enforces its floor on-chain (toAmountMin) with nothing to expire — would
    # not. Set e.g. "relay" here to deny it again if that becomes a problem.
    lifi_deny_bridges: str = ""

    # Race tuning
    provider_timeout_ms: int = 1500
    # Bridges call cross-chain aggregators (route-finding across many bridges) and are legitimately
    # slower than a same-chain swap, so they get their own, larger bound.
    bridge_timeout_ms: int = 6000
    allowed_origins: str = "http://localhost:5173"

    @property
    def provider_timeout_s(self) -> float:
        return self.provider_timeout_ms / 1000.0

    @property
    def bridge_timeout_s(self) -> float:
        return self.bridge_timeout_ms / 1000.0

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
