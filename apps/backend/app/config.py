"""Application settings, loaded from environment / .env.

See the repo-root ``.env.example`` for the full list of variables.
"""

from __future__ import annotations

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # Read the shared .env at the repo root (two levels up from apps/backend).
    model_config = SettingsConfigDict(
        env_file=("../../.env", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Chain / RPC
    chain_id: int = 1
    rpc_url: str = "https://eth-mainnet.g.alchemy.com/v2/YOUR_KEY"

    # Internal router (fynd)
    fynd_url: str = "http://localhost:3000"

    # External aggregator APIs
    okx_api_url: str = "https://www.okx.com"
    okx_api_key: str = ""
    okx_api_secret: str = ""
    okx_api_passphrase: str = ""

    oneinch_api_url: str = "https://api.1inch.dev"
    oneinch_api_key: str = ""

    # Race tuning
    provider_timeout_ms: int = 1500
    allowed_origins: str = "http://localhost:5173"

    @property
    def provider_timeout_s(self) -> float:
        return self.provider_timeout_ms / 1000.0

    @property
    def cors_origins(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
