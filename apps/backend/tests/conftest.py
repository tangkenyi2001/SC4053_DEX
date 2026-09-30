"""Shared test fixtures: lightweight fake providers with no real HTTP."""

from __future__ import annotations

import asyncio

import pytest

from app.config import Settings, get_settings
from app.models import NormalizedQuote, QuoteRequest
from app.providers.base import Provider


@pytest.fixture(autouse=True)
def _isolate_dotenv():
    """Keep the developer's local .env (deployed routers, real API keys) out of unit tests, so tests
    depend only on the Settings they construct explicitly. Restores afterwards."""
    original = Settings.model_config.get("env_file")
    Settings.model_config["env_file"] = None
    get_settings.cache_clear()
    try:
        yield
    finally:
        Settings.model_config["env_file"] = original
        get_settings.cache_clear()

SAMPLE_REQUEST = QuoteRequest(
    token_in="0xTokenIn",
    token_out="0xTokenOut",
    amount_in="1000000000000000000",  # 1e18
    slippage_bps=50,
    deadline_seconds=600,
    taker="0xTaker",
)


def make_quote(
    provider: str,
    amount_out: str,
    gas_cost: str = "0",
    gas: int = 150_000,
    token_out_per_wei: float | None = None,
) -> NormalizedQuote:
    return NormalizedQuote(
        provider=provider,
        amount_out=amount_out,
        gas_estimate=gas,
        gas_cost_in_token_out=gas_cost,
        token_out_per_wei=token_out_per_wei,
        target_contract=f"0x{provider}Router",
        call_data="0xdeadbeef",
        value="0",
        allowance_target=f"0x{provider}Router",
    )


class FakeProvider(Provider):
    """Returns a preset quote, optionally after a delay or by raising."""

    def __init__(self, name: str, quote: NormalizedQuote | None = None, *, delay: float = 0.0, error: Exception | None = None):
        self.name = name
        self._quote = quote
        self._delay = delay
        self._error = error

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:  # type: ignore[override]
        if self._delay:
            await asyncio.sleep(self._delay)
        if self._error is not None:
            raise self._error
        assert self._quote is not None
        return self._quote
