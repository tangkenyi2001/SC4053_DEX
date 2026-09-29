"""Bridge engine: LI.FI cross-chain adapter mapping + solver ranking + response builder (mocked)."""

from __future__ import annotations

import httpx
import respx

from app.bridge import build_bridge_response, solve_bridge
from app.config import Settings
from app.models import BridgeQuote, BridgeRequest
from app.providers.base import BridgeProvider
from app.providers.lifi_bridge import LifiBridgeProvider

WETH_BASE = "0x4200000000000000000000000000000000000006"
USDC_ARB = "0xaf88d065e77c8cC2239327C5EDb3A432268e5831"
BASE = "https://li.quest"
DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE"
TAKER = "0x1111111111111111111111111111111111111111"

# Base -> Arbitrum, WETH -> USDC (cross-chain + token change in one route).
QUOTE = {
    "tool": "across",
    "estimate": {
        "toAmount": "265000000",
        "toAmountMin": "263000000",
        "approvalAddress": DIAMOND,
        "fromAmountUSD": "265.50",
        "toAmountUSD": "265.00",
        "executionDuration": 92,
        "gasCosts": [{"amountUSD": "1.20"}],
        "feeCosts": [{"amountUSD": "0.35"}, {"amountUSD": "0.15"}],
    },
    "transactionRequest": {"to": DIAMOND, "data": "0xbridge", "value": "0x0"},
}

REQ = BridgeRequest(
    token_in=WETH_BASE, token_out=USDC_ARB, amount_in="100000000000000000",
    from_chain_id=8453, to_chain_id=42161, slippage_bps=50, taker=TAKER,
)


def _settings() -> Settings:
    return Settings(lifi_api_url=BASE, lifi_api_key="", lifi_integrator="sc4053-dex")


async def test_lifi_bridge_maps_cross_chain_quote():
    async with respx.mock:
        route = respx.get(url__startswith=f"{BASE}/v1/quote").mock(
            return_value=httpx.Response(200, json=QUOTE)
        )
        async with httpx.AsyncClient() as client:
            q = await LifiBridgeProvider(_settings(), client).get_bridge_quote(REQ)

    sent = str(route.calls.last.request.url)
    assert "fromChain=8453" in sent and "toChain=42161" in sent
    # Bridges execute from the wallet: sender AND recipient are the taker.
    assert f"fromAddress={TAKER}" in sent
    assert f"toAddress={TAKER}" in sent
    assert "slippage=0.005" in sent

    assert q.provider == "lifi" and q.tool == "across"
    assert q.amount_out == "265000000"
    assert q.min_amount_out == "263000000"  # toAmountMin, the guaranteed floor
    assert q.allowance_target == DIAMOND
    assert q.value == "0"  # parsed from hex "0x0"
    assert q.gas_cost_usd == 1.20
    assert q.fee_cost_usd == 0.5  # 0.35 + 0.15
    assert q.estimated_duration_s == 92
    assert q.from_chain_id == 8453 and q.to_chain_id == 42161


async def test_lifi_bridge_sends_from_taker_not_router():
    # Even with a router configured, bridges must send from the taker (direct-wallet execution).
    s = _settings()
    s.aggregator_router_address = "0x2222222222222222222222222222222222222222"
    async with respx.mock:
        route = respx.get(url__startswith=f"{BASE}/v1/quote").mock(
            return_value=httpx.Response(200, json=QUOTE)
        )
        async with httpx.AsyncClient() as client:
            await LifiBridgeProvider(s, client).get_bridge_quote(REQ)
    sent = str(route.calls.last.request.url)
    assert f"fromAddress={TAKER}" in sent
    assert "0x2222222222222222222222222222222222222222" not in sent


# --- solver ranking / response ------------------------------------------------------------------ #


class _FakeBridge(BridgeProvider):
    def __init__(self, name: str, quote: BridgeQuote | None = None, error: Exception | None = None):
        self.name = name
        self._quote = quote
        self._error = error

    async def get_bridge_quote(self, req: BridgeRequest) -> BridgeQuote:  # type: ignore[override]
        if self._error is not None:
            raise self._error
        assert self._quote is not None
        return self._quote


def _bq(provider: str, min_out: str, amount_out: str | None = None) -> BridgeQuote:
    return BridgeQuote(
        provider=provider, tool="x", from_chain_id=8453, to_chain_id=42161,
        amount_out=amount_out or min_out, min_amount_out=min_out,
        target_contract="0xTarget", call_data="0x", value="0", allowance_target="0xTarget",
    )


async def test_solve_bridge_ranks_by_min_amount_out_and_drops_failures():
    providers = [
        _FakeBridge("a", _bq("a", "100")),
        _FakeBridge("b", _bq("b", "200")),
        _FakeBridge("c", error=RuntimeError("boom")),
    ]
    ranked, errors = await solve_bridge(providers, REQ, timeout_s=1.0)
    # Higher guaranteed output first; the failing provider is dropped (but its error is kept).
    assert [q.provider for q in ranked] == ["b", "a"]
    assert len(errors) == 1


async def test_is_rate_limited_detects_429():
    import httpx as _httpx

    from app.bridge import is_rate_limited

    resp = _httpx.Response(429, request=_httpx.Request("GET", "https://li.quest/v1/quote"))
    err = _httpx.HTTPStatusError("rate limited", request=resp.request, response=resp)
    assert is_rate_limited([err]) is True
    assert is_rate_limited([RuntimeError("other")]) is False


def test_build_bridge_response_carries_floor_and_chains():
    winner = _bq("lifi", "263000000", "265000000")
    resp = build_bridge_response(winner, [winner], REQ)
    assert resp.expected_output == "265000000"
    assert resp.minimum_output == "263000000"
    assert resp.from_chain_id == 8453 and resp.to_chain_id == 42161
    assert resp.allowance_target == "0xTarget"
