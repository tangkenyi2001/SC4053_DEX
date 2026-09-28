"""FastAPI entrypoint for the Meta-DEX Aggregator backend."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.models import NormalizedQuote, QuoteRequest, QuoteResponse
from app.payload import apply_slippage, build_response
from app.pricing import fetch_gas_price_wei, fetch_token_out_per_wei
from app.providers import build_providers
from app.simulation import route_settles
from app.solver import select_executable, solve

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # One shared HTTP client for all providers, reused across requests (connection pooling).
    async with httpx.AsyncClient(timeout=httpx.Timeout(settings.provider_timeout_s + 1)) as client:
        app.state.http = client
        app.state.providers = build_providers(settings, client)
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
    # One uniform gas price + one on-chain ETH->token_out price for the whole race, fetched
    # concurrently. The price fills gas normalization for providers that don't return token prices.
    gas_price_wei, fallback_price = await asyncio.gather(
        fetch_gas_price_wei(app.state.http, settings.gas_price_rpc_urls),
        fetch_token_out_per_wei(
            app.state.http, settings.gas_price_rpc_urls, settings.chain_id, req.token_out
        ),
    )
    ranked = await solve(
        app.state.providers, req, settings.provider_timeout_s, gas_price_wei, fallback_price
    )
    if not ranked:
        raise HTTPException(status_code=502, detail="No provider returned a quote in time")

    # The user's absolute floor: the least output they agreed to accept, anchored to the best quote.
    floor = apply_slippage(int(ranked[0].amount_out), req.slippage_bps)

    # Off-chain fallback: when enabled and a router is configured, simulate routes best-first and pick
    # the best one that actually settles (see app/simulation.py). Otherwise the top-ranked route wins.
    verify = None
    if settings.simulate_routes and settings.aggregator_router_address:
        async def verify(q: NormalizedQuote) -> bool | None:
            return await route_settles(
                app.state.http,
                settings.rpc_url,
                settings.aggregator_router_address,
                req.token_in,
                q,
            )

    winner = await select_executable(ranked, floor, verify)
    return build_response(
        winner=winner, candidates=ranked, req=req, minimum_output_override=floor
    )
