"""BinanceProvider adapter: X-OC signed request + quote-and-swap response mapping (mocked)."""

from __future__ import annotations

import httpx
import respx

from app.config import Settings
from app.models import QuoteRequest
from app.providers.binance import BinanceProvider

WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
BASE = "https://web3.binance.com/build"
SWAP_CONTRACT = "0xB44446b0c8E56988c34f7Ff73Ae904982b5FdDA5"
ENDPOINT = f"{BASE}/api/v1/dex/aggregator/quote-and-swap"

RESPONSE = {
    "code": "000000",
    "data": {
        "routerResult": {
            "toTokenAmount": "264197110",
            "estimateGasFee": "550000",
            "priceImpactPercent": "0.02",
        },
        "tx": {"to": SWAP_CONTRACT, "data": "0xabc123", "value": "0", "gas": "600000"},
    },
}


def _settings() -> Settings:
    return Settings(
        chain_id=1,
        binance_api_url=BASE,
        binance_api_key="BX-test",
        binance_api_secret="secret",
        binance_vendor="",
        aggregator_router_address="",
    )


async def test_binance_signs_and_maps():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="100000000000000000", slippage_bps=50, taker="0x1111111111111111111111111111111111111111")
    async with respx.mock:
        route = respx.get(url__startswith=ENDPOINT).mock(return_value=httpx.Response(200, json=RESPONSE))
        async with httpx.AsyncClient() as client:
            q = await BinanceProvider(_settings(), client).get_quote(req)

    sent = route.calls.last.request
    # Web3 X-OC signing scheme (not the spot X-MBX-APIKEY).
    for h in ("x-oc-apikey", "x-oc-sign", "x-oc-timestamp", "x-oc-recv-window"):
        assert h in sent.headers
    assert sent.headers["x-oc-apikey"] == "BX-test"
    assert "binanceChainId=1" in str(sent.url)
    assert "slippagePercent=0.5" in str(sent.url)
    assert "vendor=LiquidMesh" in str(sent.url)  # default when BINANCE_VENDOR is blank

    assert q.provider == "binance"
    assert q.amount_out == "264197110"
    assert q.gas_estimate == 550000
    assert q.target_contract == SWAP_CONTRACT
    assert q.allowance_target == SWAP_CONTRACT
    assert q.call_data == "0xabc123"
    assert q.price_impact_bps == 2


def test_binance_signature_is_hmac_over_build_path():
    # Signature must cover the /build-prefixed path (verified against Binance's connector source).
    import base64
    import hashlib
    import hmac

    p = BinanceProvider(_settings(), None)  # type: ignore[arg-type]
    ts = "2026-09-28T00:00:00.000Z"
    query = "binanceChainId=1"
    expected = base64.b64encode(
        hmac.new(b"secret", f"{ts}GET/build/api/v1/dex/aggregator/quote-and-swap?{query}".encode(), hashlib.sha256).digest()
    ).decode()
    assert p._sign(query, ts) == expected


async def test_binance_uses_request_chain_id():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", chain_id=56, slippage_bps=50)
    async with respx.mock:
        route = respx.get(url__startswith=ENDPOINT).mock(return_value=httpx.Response(200, json=RESPONSE))
        async with httpx.AsyncClient() as client:
            await BinanceProvider(_settings(), client).get_quote(req)
    assert "binanceChainId=56" in str(route.calls.last.request.url)


async def test_binance_raises_on_error_code():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    async with respx.mock:
        respx.get(url__startswith=ENDPOINT).mock(
            return_value=httpx.Response(200, json={"code": "40001", "message": "PARAM_ERROR"})
        )
        async with httpx.AsyncClient() as client:
            try:
                await BinanceProvider(_settings(), client).get_quote(req)
                assert False, "expected ValueError"
            except ValueError as e:
                assert "40001" in str(e)
