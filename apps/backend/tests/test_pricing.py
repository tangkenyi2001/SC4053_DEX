"""Gas oracle: conversion helper + RPC fetch with fallback."""

from __future__ import annotations

import httpx
import respx

import app.pricing as pricing
from app.pricing import (
    DEFAULT_GAS_PRICE_WEI,
    fetch_gas_price_wei,
    fetch_token_out_per_wei,
    gas_cost_in_token_out,
)

PRIMARY = "https://primary.example/rpc"
FALLBACK = "https://fallback.example/rpc"

WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"


def setup_function():
    # Reset module-level caches so tests don't leak values into each other.
    pricing._cache.update(ts=0.0, value=0)
    pricing._price_cache.clear()


def test_gas_cost_in_token_out():
    # 216000 gas x 0.44 gwei x 2.6456e-9 token_out/wei ~= 0.25 USDC (253k units)
    cost = gas_cost_in_token_out(216000, 444376395, 2.64557e-9)
    assert 250_000 <= cost <= 258_000


async def test_fetch_uses_primary_when_it_answers():
    async with respx.mock:
        respx.post(PRIMARY).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x3b9aca00"})
        )
        async with httpx.AsyncClient() as c:
            assert await fetch_gas_price_wei(c, [PRIMARY, FALLBACK]) == 1_000_000_000


async def test_fetch_skips_rpc_error_and_falls_back():
    async with respx.mock:
        # Primary returns a JSON-RPC error (like a placeholder/unauthenticated key) -> skip it.
        respx.post(PRIMARY).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "error": {"code": -32600}})
        )
        respx.post(FALLBACK).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x2540be400"})
        )
        async with httpx.AsyncClient() as c:
            assert await fetch_gas_price_wei(c, [PRIMARY, FALLBACK]) == 10_000_000_000


async def test_fetch_returns_default_when_all_fail():
    async with respx.mock:
        respx.post(PRIMARY).mock(return_value=httpx.Response(500))
        respx.post(FALLBACK).mock(side_effect=httpx.ConnectError("boom"))
        async with httpx.AsyncClient() as c:
            assert await fetch_gas_price_wei(c, [PRIMARY, FALLBACK]) == DEFAULT_GAS_PRICE_WEI


async def test_fetch_token_out_per_wei_from_quoter():
    amount_out = 2644258364  # 1 WETH -> USDC (6dp)
    result = "0x" + f"{amount_out:064x}"
    async with respx.mock:
        respx.post(PRIMARY).mock(return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": result}))
        async with httpx.AsyncClient() as c:
            price = await fetch_token_out_per_wei(c, [PRIMARY], 1, USDC)
    assert price == amount_out / 1e18


async def test_token_out_per_wei_is_one_for_weth():
    async with httpx.AsyncClient() as c:  # no HTTP: WETH short-circuits
        assert await fetch_token_out_per_wei(c, [PRIMARY], 1, WETH) == 1.0


async def test_token_out_per_wei_none_for_unsupported_chain():
    async with httpx.AsyncClient() as c:
        assert await fetch_token_out_per_wei(c, [PRIMARY], 999999, USDC) is None
