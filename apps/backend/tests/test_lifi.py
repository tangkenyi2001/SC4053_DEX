"""LifiProvider adapter: request shaping + response mapping incl. hex value parsing (mocked)."""

from __future__ import annotations

import httpx
import respx

from app.config import Settings
from app.models import QuoteRequest
from app.providers.lifi import LifiProvider, _to_int

WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
BASE = "https://li.quest"
DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE"

QUOTE = {
    "tool": "nordstern",
    "action": {"toToken": {"priceUSD": "1.0004", "decimals": 6}},
    "estimate": {
        "toAmount": "263900962",
        "toAmountMin": "262581457",
        "approvalAddress": DIAMOND,
        "fromAmountUSD": "264.5770",
        "toAmountUSD": "264.0136",
        "gasCosts": [
            {"estimate": "547271", "price": "221204211", "token": {"symbol": "ETH", "priceUSD": "2645.77", "decimals": 18}}
        ],
    },
    "transactionRequest": {"to": DIAMOND, "data": "0x5fd9ae2e", "value": "0x0", "gasLimit": "0xadb1c"},
}


def _settings() -> Settings:
    # Pin lifi_integrator so the test doesn't inherit whatever LIFI_INTEGRATOR the local .env sets.
    return Settings(
        chain_id=1, lifi_api_url=BASE, lifi_api_key="", lifi_integrator="sc4053-dex",
        aggregator_router_address="",
    )


def test_to_int_parses_hex_and_decimal():
    assert _to_int("0x0") == 0
    assert _to_int("0xadb1c") == 0xADB1C
    assert _to_int("123") == 123
    assert _to_int(None) == 0


async def test_lifi_maps_quote():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="100000000000000000", slippage_bps=50, taker="0x1111111111111111111111111111111111111111")
    async with respx.mock:
        route = respx.get(url__startswith=f"{BASE}/v1/quote").mock(
            return_value=httpx.Response(200, json=QUOTE)
        )
        async with httpx.AsyncClient() as client:
            q = await LifiProvider(_settings(), client).get_quote(req)

    sent = str(route.calls.last.request.url)
    assert "slippage=0.005" in sent
    assert "integrator=sc4053-dex" in sent

    assert q.provider == "lifi"
    assert q.amount_out == "263900962"
    assert q.gas_estimate == 547271
    assert q.target_contract == DIAMOND
    assert q.allowance_target == DIAMOND  # estimate.approvalAddress
    assert q.value == "0"  # parsed from hex "0x0"
    assert q.token_out_per_wei == (2645.77 / 1.0004) * (10**6) / 1e18
    assert q.price_impact_bps == 21  # (264.577-264.0136)/264.577 * 1e4


async def test_lifi_uses_request_chain_id():
    # Same-chain swap on the request's chain (bridging with fromChain != toChain is Phase 3).
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", chain_id=8453, slippage_bps=50, taker="0x1111111111111111111111111111111111111111")
    async with respx.mock:
        route = respx.get(url__startswith=f"{BASE}/v1/quote").mock(
            return_value=httpx.Response(200, json=QUOTE)
        )
        async with httpx.AsyncClient() as client:
            await LifiProvider(_settings(), client).get_quote(req)
    sent = str(route.calls.last.request.url)
    assert "fromChain=8453" in sent and "toChain=8453" in sent
