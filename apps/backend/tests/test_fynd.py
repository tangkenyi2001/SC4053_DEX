"""FyndProvider adapter: request shaping + response mapping (HTTP mocked with respx)."""

from __future__ import annotations

import httpx
import respx

from app.config import Settings
from app.models import QuoteRequest
from app.providers.fynd import FyndProvider

WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
ROUTER = "0x1644d2477f809cc2c71bccfd6dc9497e3f83210d"

QUOTE_URL = "https://fynd-api.propellerheads.xyz/v1/ethereum/quote"

SAMPLE_RESPONSE = {
    "orders": [
        {
            "order_id": "abc",
            "status": "success",
            "amount_in": "100000000000000000",
            "amount_out": "264539892",
            "amount_out_net_gas": "264471439",
            "gas_estimate": "181538",
            "gas_price": "156445534",
            "price_impact_bps": 1,
            "route": {"swaps": []},
            "transaction": {"to": ROUTER, "value": "0", "data": "0x0c1a0ee7deadbeef"},
            "algorithm": "aperture",
        }
    ],
    "total_gas_estimate": "181538",
    "solve_time_ms": 5,
}


def _settings() -> Settings:
    return Settings(
        chain_id=1,
        fynd_base_url="https://fynd-api.propellerheads.xyz",
        fynd_api_key="test-key",
        aggregator_router_address="",
    )


async def test_fynd_maps_response_and_derives_gas_cost():
    req = QuoteRequest(
        token_in=WETH, token_out=USDC, amount_in="100000000000000000",
        slippage_bps=50, taker="0x1111111111111111111111111111111111111111",
    )
    async with respx.mock:
        route = respx.post(QUOTE_URL).mock(return_value=httpx.Response(200, json=SAMPLE_RESPONSE))
        async with httpx.AsyncClient() as client:
            q = await FyndProvider(_settings(), client).get_quote(req)

    assert route.called
    sent = route.calls.last.request
    assert sent.headers["authorization"] == "test-key"  # raw key, no Bearer
    import json

    body = json.loads(sent.content)
    assert body["orders"][0]["side"] == "sell"
    assert body["orders"][0]["sender"] == req.taker  # no router address -> taker
    assert body["options"]["encoding_options"]["slippage"] == "0.005"  # 50 bps

    assert q.provider == "fynd"
    assert q.amount_out == "264539892"
    # fallback gas cost in token_out = amount_out - amount_out_net_gas
    assert q.gas_cost_in_token_out == str(264539892 - 264471439)
    # ETH->token_out price backed out for the uniform-gas-price solver.
    assert q.token_out_per_wei is not None and q.token_out_per_wei > 0
    assert q.target_contract == ROUTER
    assert q.allowance_target == ROUTER
    assert q.call_data == "0x0c1a0ee7deadbeef"


async def test_fynd_uses_router_address_as_sender_when_set():
    settings = _settings()
    settings.aggregator_router_address = "0x2222222222222222222222222222222222222222"
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=100, taker="0x1111111111111111111111111111111111111111")
    async with respx.mock:
        route = respx.post(QUOTE_URL).mock(return_value=httpx.Response(200, json=SAMPLE_RESPONSE))
        async with httpx.AsyncClient() as client:
            await FyndProvider(settings, client).get_quote(req)

    import json

    body = json.loads(route.calls.last.request.content)
    assert body["orders"][0]["sender"] == settings.aggregator_router_address
    assert body["options"]["encoding_options"]["slippage"] == "0.01"  # 100 bps


async def test_fynd_raises_on_no_route():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    bad = {"orders": [{"status": "no_route_found", "transaction": None}]}
    async with respx.mock:
        respx.post(QUOTE_URL).mock(return_value=httpx.Response(200, json=bad))
        async with httpx.AsyncClient() as client:
            try:
                await FyndProvider(_settings(), client).get_quote(req)
                assert False, "expected ValueError"
            except ValueError:
                pass
