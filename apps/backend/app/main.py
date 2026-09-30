"""FastAPI entrypoint for the Meta-DEX Aggregator backend."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.bridge import build_bridge_providers, build_bridge_response, is_rate_limited, solve_bridge
from app.config import get_settings
from app.models import BridgeRequest, BridgeResponse, QuoteRequest, QuoteResponse
from app.payload import build_response
from app.pricing import fetch_gas_price_wei, fetch_token_out_per_wei
from app.providers import build_providers
from app.solver import filter_executable, solve

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # One shared HTTP client for all providers, reused across requests (connection pooling). The
    # client timeout covers the slower bridge race; the swap race stays bounded by asyncio.wait_for.
    async with httpx.AsyncClient(timeout=httpx.Timeout(settings.bridge_timeout_s + 1)) as client:
        app.state.http = client
        app.state.providers = build_providers(settings, client)
        app.state.bridge_providers = build_bridge_providers(settings, client)
        yield


app = FastAPI(title="SC4053 Meta-DEX Aggregator", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/healthz")
async def healthz() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/quote", response_model=QuoteResponse)
async def quote(req: QuoteRequest) -> QuoteResponse:
    # One uniform gas price + one on-chain native->token_out price for the whole race, fetched
    # concurrently on the request's own chain. The price fills gas normalization for providers that
    # don't return token prices. RPC selection is per-chain so an L2 never inherits mainnet gas.
    rpc_urls = settings.rpc_urls_for(req.chain_id)
    gas_price_wei, fallback_price = await asyncio.gather(
        fetch_gas_price_wei(app.state.http, rpc_urls),
        fetch_token_out_per_wei(app.state.http, rpc_urls, req.chain_id, req.token_out),
    )
    ranked = await solve(
        app.state.providers, req, settings.provider_timeout_s, gas_price_wei, fallback_price
    )
    # Only offer routes the on-chain router can actually settle (allowlisted target); otherwise a
    # non-executable winner (e.g. 0x's WETH<->ETH unwrap via the WETH contract) would revert.
    ranked = filter_executable(ranked, req.chain_id)
    if not ranked:
        raise HTTPException(status_code=502, detail="No provider returned a quote in time")
    return build_response(winner=ranked[0], candidates=ranked, req=req)


@app.post("/bridge", response_model=BridgeResponse)
async def bridge(req: BridgeRequest) -> BridgeResponse:
    # Cross-chain race: rank bridge providers by guaranteed destination output (min_amount_out).
    # The winner carries either a router-mode payload (settle through AggregatorRouter.executeBridge)
    # or a direct-wallet payload, chosen per source chain inside the adapter (see lifi_bridge.py).
    ranked, errors = await solve_bridge(app.state.bridge_providers, req, settings.bridge_timeout_s)
    if not ranked:
        if is_rate_limited(errors):
            raise HTTPException(
                status_code=503,
                detail="Bridge provider is rate-limited right now — set LIFI_API_KEY to raise limits, or retry shortly.",
            )
        raise HTTPException(status_code=502, detail="No bridge route found in time")
    return build_bridge_response(winner=ranked[0], candidates=ranked, req=req)
