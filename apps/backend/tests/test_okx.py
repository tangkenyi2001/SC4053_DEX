"""OkxProvider adapter: V6 signing, param shaping, response mapping (HTTP mocked with respx)."""

from __future__ import annotations

import httpx
import respx

from app.config import Settings
from app.models import QuoteRequest
from app.providers.okx import OkxProvider

WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"
OKX = "https://web3.okx.com"
ROUTER = "0x8feab81d36e7576107d5de0758c1b839be31b4f6"
SPENDER = "0x40aA958dd87FC8305b97f2BA922CDdCa374bcD7f"

SWAP_RESPONSE = {
    "code": "0",
    "msg": "",
    "data": [
        {
            "routerResult": {
                "toTokenAmount": "264747355",
                "estimateGasFee": "216000",
                "priceImpactPercent": "0.04",
                "fromToken": {"tokenSymbol": "WETH", "tokenUnitPrice": "2645.57", "decimal": "18"},
                "toToken": {"tokenSymbol": "USDC", "tokenUnitPrice": "1", "decimal": "6"},
            },
            "tx": {"to": ROUTER, "value": "0", "data": "0xf2c42696dead", "gas": "765582"},
        }
    ],
}
APPROVE_RESPONSE = {"code": "0", "msg": "", "data": [{"dexContractAddress": SPENDER}]}


def _settings() -> Settings:
    return Settings(
        chain_id=1,
        okx_api_url=OKX,
        okx_api_key="k",
        okx_api_secret="s",
        okx_api_passphrase="p",
        aggregator_router_address="",
    )


async def test_okx_signs_and_maps():
    req = QuoteRequest(
        token_in=WETH, token_out=USDC, amount_in="100000000000000000",
        slippage_bps=50, taker="0x1111111111111111111111111111111111111111",
    )
    async with respx.mock:
        swap = respx.get(url__startswith=f"{OKX}/api/v6/dex/aggregator/swap").mock(
            return_value=httpx.Response(200, json=SWAP_RESPONSE)
        )
        respx.get(url__startswith=f"{OKX}/api/v6/dex/aggregator/approve-transaction").mock(
            return_value=httpx.Response(200, json=APPROVE_RESPONSE)
        )
        async with httpx.AsyncClient() as client:
            q = await OkxProvider(_settings(), client).get_quote(req)

    sent = swap.calls.last.request
    # All OKX auth headers present; UA set to dodge the WAF.
    for h in ("OK-ACCESS-KEY", "OK-ACCESS-SIGN", "OK-ACCESS-TIMESTAMP", "OK-ACCESS-PASSPHRASE"):
        assert h in sent.headers
    assert "Chrome" in sent.headers["user-agent"]
    # V6 param names.
    assert "chainIndex=1" in str(sent.url)
    assert "slippagePercent=0.5" in str(sent.url)  # 50 bps -> 0.5 percent

    assert q.provider == "okx"
    assert q.amount_out == "264747355"
    assert q.gas_estimate == 216000
    assert q.target_contract == ROUTER
    assert q.allowance_target == SPENDER  # separate approve contract, not tx.to
    assert q.price_impact_bps == 4  # 0.04% -> 4 bps
    # ETH->token_out price from OKX unit prices: (2645.57/1)*1e6/1e18
    assert q.token_out_per_wei == (2645.57 / 1) * (10**6) / 1e18


async def test_okx_raises_on_api_error():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    async with respx.mock:
        respx.get(url__startswith=f"{OKX}/api/v6/dex/aggregator/swap").mock(
            return_value=httpx.Response(200, json={"code": "51000", "msg": "bad param", "data": []})
        )
        async with httpx.AsyncClient() as client:
            try:
                await OkxProvider(_settings(), client).get_quote(req)
                assert False, "expected ValueError"
            except ValueError as e:
                assert "51000" in str(e)


async def test_okx_uses_request_chain_and_caches_spender_per_chain():
    # Same provider instance, two different chains: chainIndex must follow the request, and the
    # approve-spender cache must be keyed by chain (regression: a shared slot would hand chain 56
    # chain 8453's spender for the singleton's whole lifetime).
    async with respx.mock:
        swap = respx.get(url__startswith=f"{OKX}/api/v6/dex/aggregator/swap").mock(
            return_value=httpx.Response(200, json=SWAP_RESPONSE)
        )
        approve = respx.get(
            url__startswith=f"{OKX}/api/v6/dex/aggregator/approve-transaction"
        ).mock(return_value=httpx.Response(200, json=APPROVE_RESPONSE))
        async with httpx.AsyncClient() as client:
            provider = OkxProvider(_settings(), client)
            await provider.get_quote(
                QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", chain_id=8453, slippage_bps=50)
            )
            await provider.get_quote(
                QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", chain_id=56, slippage_bps=50)
            )

    assert "chainIndex=8453" in str(swap.calls[0].request.url)
    assert "chainIndex=56" in str(swap.calls[1].request.url)
    # Fetched once per chain (2x), not reused across chains.
    assert approve.call_count == 2
    assert set(provider._approve_spender) == {8453, 56}


async def test_okx_reuses_cached_spender_on_same_chain():
    # Second quote on the SAME chain must reuse the cached spender (no second approve fetch).
    async with respx.mock:
        respx.get(url__startswith=f"{OKX}/api/v6/dex/aggregator/swap").mock(
            return_value=httpx.Response(200, json=SWAP_RESPONSE)
        )
        approve = respx.get(
            url__startswith=f"{OKX}/api/v6/dex/aggregator/approve-transaction"
        ).mock(return_value=httpx.Response(200, json=APPROVE_RESPONSE))
        async with httpx.AsyncClient() as client:
            provider = OkxProvider(_settings(), client)
            req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", chain_id=1, slippage_bps=50)
            await provider.get_quote(req)
            await provider.get_quote(req)
    assert approve.call_count == 1  # cache hit on the second quote
