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
        """Preferred RPC first, keyless public node as fallback."""
        return [self.rpc_url, self.gas_price_rpc_url]

    # Internal router (fynd). Hosted API by default; point fynd_base_url at http://localhost:3000
    # (and clear fynd_api_key) to use a self-hosted `fynd serve` instance instead.
    # Accept FYND_URL as an alias for FYND_BASE_URL (older .env files use the shorter name).
    fynd_base_url: str = Field(
        default="https://fynd-api.propellerheads.xyz",
        validation_alias=AliasChoices("FYND_BASE_URL", "FYND_URL"),
    )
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

    # Race tuning
    provider_timeout_ms: int = 1500
    allowed_origins: str = "http://localhost:5173"

    # Pre-flight route simulation (off-chain fallback). When enabled AND a router address is set,
    # the backend simulates each ranked route (best net first) via eth_call on rpc_url and returns
    # the best one that actually settles and still clears the user's slippage floor — so a reverting
    # top provider falls back to the next-best route without any on-chain routing or wasted gas.
    simulate_routes: bool = False

    @property
    def provider_timeout_s(self) -> float:
        return self.provider_timeout_ms / 1000.0

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
