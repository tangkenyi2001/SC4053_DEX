"""FastAPI entrypoint for the Meta-DEX Aggregator backend."""

from __future__ import annotations

from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.models import QuoteRequest, QuoteResponse
from app.payload import build_response
from app.providers import build_providers
from app.solver import solve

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
    ranked = await solve(app.state.providers, req, settings.provider_timeout_s)
    if not ranked:
        raise HTTPException(status_code=502, detail="No provider returned a quote in time")
    return build_response(winner=ranked[0], candidates=ranked, req=req)
