"""ZeroExProvider adapter: v2 allowance-holder request + response mapping (mocked)."""

from __future__ import annotations

import httpx
import respx

from app.config import Settings
from app.models import QuoteRequest
from app.providers.zerox import ZeroExProvider

WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
BASE = "https://api.0x.org"
AH = "0x0000000000001fF3684f28c67538d4D072C22734"  # AllowanceHolder
SPENDER = "0x0000000000001fF3684f28c67538d4D072C22734"

QUOTE = {
    "liquidityAvailable": True,
    "buyAmount": "264800000",
    "minBuyAmount": "263476000",
    "sellAmount": "100000000000000000",
    "transaction": {"to": AH, "data": "0xabcdef", "value": "0", "gas": "210000"},
    "issues": {"allowance": {"actual": "0", "spender": SPENDER}, "balance": None},
    "totalNetworkFee": "1000000000000000",
}


def _settings() -> Settings:
    return Settings(chain_id=1, zerox_api_url=BASE, zerox_api_key="k", aggregator_router_address="")


async def test_zerox_maps_quote():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="100000000000000000", slippage_bps=50, taker="0x1111111111111111111111111111111111111111")
    async with respx.mock:
        route = respx.get(url__startswith=f"{BASE}/swap/allowance-holder/quote").mock(
            return_value=httpx.Response(200, json=QUOTE)
        )
        async with httpx.AsyncClient() as client:
            q = await ZeroExProvider(_settings(), client).get_quote(req)

    sent = route.calls.last.request
    assert sent.headers["0x-api-key"] == "k"
    assert sent.headers["0x-version"] == "v2"
    assert "slippageBps=50" in str(sent.url)
    assert "chainId=1" in str(sent.url)

    assert q.provider == "0x"
    assert q.amount_out == "264800000"
    assert q.gas_estimate == 210000
    assert q.target_contract == AH
    assert q.allowance_target == SPENDER  # from issues.allowance.spender
    assert q.call_data == "0xabcdef"


async def test_zerox_uses_request_chain_id():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", chain_id=42161, slippage_bps=50)
    async with respx.mock:
        route = respx.get(url__startswith=f"{BASE}/swap/allowance-holder/quote").mock(
            return_value=httpx.Response(200, json=QUOTE)
        )
        async with httpx.AsyncClient() as client:
            await ZeroExProvider(_settings(), client).get_quote(req)
    assert "chainId=42161" in str(route.calls.last.request.url)


async def test_zerox_raises_when_no_liquidity():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    async with respx.mock:
        respx.get(url__startswith=f"{BASE}/swap/allowance-holder/quote").mock(
            return_value=httpx.Response(200, json={"liquidityAvailable": False})
        )
        async with httpx.AsyncClient() as client:
            try:
                await ZeroExProvider(_settings(), client).get_quote(req)
                assert False, "expected ValueError"
            except ValueError:
                pass
