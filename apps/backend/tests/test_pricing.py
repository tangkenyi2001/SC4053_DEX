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
    pricing._cache.clear()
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


async def test_gas_price_cache_is_keyed_by_endpoint():
    # Regression (found by the live multi-chain smoke test): two chains with different RPC URLs must
    # NOT share a cached gas price. Previously the first chain's value leaked to the rest for ~5s.
    eth_rpc, l2_rpc = "https://eth.example/rpc", "https://l2.example/rpc"
    async with respx.mock:
        respx.post(eth_rpc).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x3b9aca00"})  # 1 gwei
        )
        respx.post(l2_rpc).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x5f5e100"})  # 0.1 gwei
        )
        async with httpx.AsyncClient() as c:
            assert await fetch_gas_price_wei(c, [eth_rpc]) == 1_000_000_000
            # The L2 endpoint must return its own price, not the cached mainnet 1 gwei.
            assert await fetch_gas_price_wei(c, [l2_rpc]) == 100_000_000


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


async def test_token_out_per_wei_is_one_for_wrapped_native_on_all_chains():
    # WETH on 1/42161/8453, WBNB on 56 — each short-circuits to 1.0 (no HTTP), proving every
    # supported chain has a wrapped-native entry.
    wrapped = {
        1: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
        42161: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1",
        8453: "0x4200000000000000000000000000000000000006",
        56: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c",
    }
    async with httpx.AsyncClient() as c:
        for chain_id, wnative in wrapped.items():
            assert await fetch_token_out_per_wei(c, [PRIMARY], chain_id, wnative) == 1.0


async def test_gas_price_cache_hit_skips_refetch():
    async with respx.mock:
        route = respx.post(PRIMARY).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x3b9aca00"})
        )
        async with httpx.AsyncClient() as c:
            assert await fetch_gas_price_wei(c, [PRIMARY]) == 1_000_000_000
            assert await fetch_gas_price_wei(c, [PRIMARY]) == 1_000_000_000  # served from cache
    assert route.call_count == 1


async def test_gas_price_skips_empty_url():
    async with respx.mock:
        respx.post(PRIMARY).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x3b9aca00"})
        )
        async with httpx.AsyncClient() as c:
            assert await fetch_gas_price_wei(c, ["", PRIMARY]) == 1_000_000_000


async def test_token_out_per_wei_picks_best_across_fee_tiers():
    # Four fee tiers are probed; the largest output wins and an empty ("0x") tier is skipped.
    low = "0x" + f"{100:064x}"
    high = "0x" + f"{500:064x}"
    responses = [
        httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x"}),   # skipped
        httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": low}),
        httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": high}),   # best
        httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": low}),
    ]
    async with respx.mock:
        respx.post(PRIMARY).mock(side_effect=responses)
        async with httpx.AsyncClient() as c:
            price = await fetch_token_out_per_wei(c, [PRIMARY], 1, USDC)
    assert price == 500 / 1e18


async def test_price_cache_hit_skips_refetch():
    amount_out = 2644258364
    result = "0x" + f"{amount_out:064x}"
    async with respx.mock:
        route = respx.post(PRIMARY).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": result})
        )
        async with httpx.AsyncClient() as c:
            p1 = await fetch_token_out_per_wei(c, [PRIMARY], 1, USDC)
            p2 = await fetch_token_out_per_wei(c, [PRIMARY], 1, USDC)  # cache hit
    assert p1 == p2 == amount_out / 1e18
    assert route.call_count == 4  # 4 fee tiers on the first call, none on the second


async def test_token_out_per_wei_none_when_all_rpcs_fail():
    async with respx.mock:
        respx.post(PRIMARY).mock(return_value=httpx.Response(500))
        async with httpx.AsyncClient() as c:
            # Empty URL is skipped; the real one 500s on every tier -> None.
            assert await fetch_token_out_per_wei(c, ["", PRIMARY], 1, USDC) is None


async def test_token_out_per_wei_bsc_targets_pancake_quoter():
    # BSC (56) must quote against PancakeSwap V3's QuoterV2, not a Uniswap address.
    pancake_quoter = "0xB048Bbc1Ee6b733FFfCFb9e9CeF7375518e25997"
    bsc_usdt = "0x55d398326f99059fF775485246999027B3197955"
    amount_out = 600 * 10**18
    result = "0x" + f"{amount_out:064x}"
    async with respx.mock:
        route = respx.post(PRIMARY).mock(
            return_value=httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": result})
        )
        async with httpx.AsyncClient() as c:
            price = await fetch_token_out_per_wei(c, [PRIMARY], 56, bsc_usdt)
    assert price == amount_out / 1e18
    assert pancake_quoter.lower()[2:] in route.calls.last.request.content.decode().lower()
