"""FyndProvider adapter: request shaping + response mapping (HTTP mocked with respx)."""

from __future__ import annotations

import httpx
import respx

from app.config import NATIVE_ADDRESS, Settings
from app.models import QuoteRequest
from app.providers.fynd import FyndProvider

WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
ROUTER = "0x1644d2477f809cc2c71bccfd6dc9497e3f83210d"
NULL_ADDRESS = "0x0000000000000000000000000000000000000000"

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


async def test_fynd_projects_route_swaps():
    # A split route: 70% WETH->USDC direct, 30% WETH->DAI->USDC.
    dai = "0x6B175474E89094C44Da98b954EedeAC495271d0F"
    resp = {
        "orders": [
            {
                **SAMPLE_RESPONSE["orders"][0],
                "route": {
                    "swaps": [
                        {
                            "component_id": "0xpool1",
                            "protocol": "uniswap_v3",
                            "token_in": WETH,
                            "token_out": USDC,
                            "split": 0.7,
                        },
                        {
                            "component_id": "0xpool2",
                            "protocol": "uniswap_v2",
                            "token_in": WETH,
                            "token_out": dai,
                            "split": 0.3,
                        },
                        {
                            "component_id": "0xpool3",
                            "protocol": "curve",
                            "token_in": dai,
                            "token_out": USDC,
                            "split": 0.3,
                        },
                    ]
                },
            }
        ]
    }
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    async with respx.mock:
        respx.post(QUOTE_URL).mock(return_value=httpx.Response(200, json=resp))
        async with httpx.AsyncClient() as client:
            q = await FyndProvider(_settings(), client).get_quote(req)

    assert q.route is not None
    assert len(q.route.hops) == 3
    h0 = q.route.hops[0]
    assert h0.token_in == WETH and h0.token_out == USDC
    assert h0.protocol == "uniswap_v3" and h0.pool == "0xpool1" and h0.split == 0.7
    assert q.route.hops[1].split == 0.3 and q.route.hops[2].protocol == "curve"


async def test_fynd_uses_chain_path_segment():
    # A non-default chain_id maps to fynd's chain-name path segment (…/v1/base/quote).
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", chain_id=8453, slippage_bps=50)
    base_quote_url = "https://fynd-api.propellerheads.xyz/v1/base/quote"
    async with respx.mock:
        route = respx.post(base_quote_url).mock(return_value=httpx.Response(200, json=SAMPLE_RESPONSE))
        async with httpx.AsyncClient() as client:
            q = await FyndProvider(_settings(), client).get_quote(req)
    assert route.called  # request hit the /base/ path, not /ethereum/
    assert q.provider == "fynd"


async def test_fynd_route_none_when_absent():
    # No route key at all -> route stays None (external-provider-style), no crash.
    resp = {"orders": [{k: v for k, v in SAMPLE_RESPONSE["orders"][0].items() if k != "route"}]}
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    async with respx.mock:
        respx.post(QUOTE_URL).mock(return_value=httpx.Response(200, json=resp))
        async with httpx.AsyncClient() as client:
            q = await FyndProvider(_settings(), client).get_quote(req)
    assert q.route is None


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


async def test_fynd_translates_native_sentinel_to_null_address():
    # Fynd's hosted API rejects the EIP-7528 sentinel (no_route_found/timeout) but accepts
    # address(0) for native ETH, returning tx.value = amount_in (settleable via AggregatorRouter,
    # which forwards native input as raw msg.value) — verified against the live API.
    req = QuoteRequest(
        token_in=NATIVE_ADDRESS, token_out=USDC, amount_in="1000000000000000000", slippage_bps=50,
    )
    native_resp = {
        "orders": [
            {
                **SAMPLE_RESPONSE["orders"][0],
                "transaction": {"to": ROUTER, "value": "1000000000000000000", "data": "0xdead"},
            }
        ]
    }
    async with respx.mock:
        route = respx.post(QUOTE_URL).mock(return_value=httpx.Response(200, json=native_resp))
        async with httpx.AsyncClient() as client:
            q = await FyndProvider(_settings(), client).get_quote(req)

    import json

    body = json.loads(route.calls.last.request.content)
    assert body["orders"][0]["token_in"] == NULL_ADDRESS  # not the EIP-7528 sentinel, not WETH
    assert body["orders"][0]["token_out"] == USDC
    assert q.value == "1000000000000000000"  # forwards as raw msg.value, not a transferFrom pull


async def test_fynd_route_hops_use_our_native_sentinel_not_address_zero():
    """Regression: fynd's address(0) must not leak out of the adapter into route hops.

    The frontend rebuilds the route graph by walking hops from the REQUEST's token_in (EIP-7528 for
    native). A hop labelled address(0) never matches that start token, so path enumeration returns
    nothing and the whole route renders as two disconnected nodes with no pools and no edges.
    """
    zero = "0x0000000000000000000000000000000000000000"
    resp = {
        "orders": [
            {
                **SAMPLE_RESPONSE["orders"][0],
                "route": {
                    "swaps": [
                        {
                            "component_id": "0xwrap",
                            "protocol": "native_wrapper",
                            "token_in": zero,
                            "token_out": WETH,
                            "split": 1.0,
                        },
                        {
                            "component_id": "0xpool",
                            "protocol": "uniswap_v3",
                            "token_in": WETH,
                            "token_out": USDC,
                            "split": 1.0,
                        },
                    ]
                },
            }
        ]
    }
    req = QuoteRequest(
        token_in=NATIVE_ADDRESS, token_out=USDC, amount_in="1000000000000000000", slippage_bps=50,
    )
    async with respx.mock:
        respx.post(QUOTE_URL).mock(return_value=httpx.Response(200, json=resp))
        async with httpx.AsyncClient() as client:
            q = await FyndProvider(_settings(), client).get_quote(req)

    assert q.route is not None
    # The first hop must chain off the token the user is selling, or the graph cannot be walked.
    assert q.route.hops[0].token_in.lower() == NATIVE_ADDRESS.lower()
    assert q.route.hops[0].token_in.lower() != zero
    assert q.route.hops[0].protocol == "native_wrapper"
    # ERC-20 addresses are untouched in both directions.
    assert q.route.hops[0].token_out.lower() == WETH.lower()
    assert q.route.hops[1].token_out.lower() == USDC.lower()


async def test_fynd_raises_when_status_success_but_no_transaction():
    # Encoding failed: status is success but no transaction to submit.
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    bad = {"orders": [{"status": "success", "transaction": None}]}
    async with respx.mock:
        respx.post(QUOTE_URL).mock(return_value=httpx.Response(200, json=bad))
        async with httpx.AsyncClient() as client:
            try:
                await FyndProvider(_settings(), client).get_quote(req)
                assert False, "expected ValueError"
            except ValueError as e:
                assert "no transaction" in str(e)
