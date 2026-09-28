"""Gas oracle: one uniform gas price for the whole race, plus the gas->token_out conversion.

Rationale (see the design discussion in docs/BACKLOG.md M1): the gas *price* (wei per gas) is a
network property of the block a swap lands in — the same for every route submitted in that block —
so we read ONE current value and apply it to every provider. What legitimately differs per provider
is the gas *units* their route burns (and the ETH->token_out price, which each adapter supplies as
``token_out_per_wei``). Using each provider's self-reported gas price instead would just import their
sampling noise (different blocks/heuristics), not a real cost difference.
"""

from __future__ import annotations

import time

import httpx

#: Fallback if every RPC source fails, so ranking degrades gracefully instead of erroring.
DEFAULT_GAS_PRICE_WEI = 1_000_000_000  # 1 gwei

_CACHE_TTL_S = 5.0
_cache: dict[str, float | int] = {"ts": 0.0, "value": 0}


async def fetch_gas_price_wei(client: httpx.AsyncClient, rpc_urls: list[str]) -> int:
    """Current network gas price (wei), via eth_gasPrice. Tries each RPC in order, caches ~5s.

    A configured endpoint that answers with a JSON-RPC error (e.g. a placeholder key) is skipped in
    favor of the next URL. Returns the last known value, then the static default, if all fail.
    """
    now = time.monotonic()
    if _cache["value"] and now - _cache["ts"] < _CACHE_TTL_S:
        return int(_cache["value"])

    for url in rpc_urls:
        if not url:
            continue
        try:
            resp = await client.post(
                url, json={"jsonrpc": "2.0", "id": 1, "method": "eth_gasPrice", "params": []}
            )
            resp.raise_for_status()
            result = resp.json().get("result")
            if result:
                value = int(result, 16)
                _cache.update(ts=now, value=value)
                return value
        except (httpx.HTTPError, ValueError, KeyError):
            continue

    return int(_cache["value"]) or DEFAULT_GAS_PRICE_WEI


def gas_cost_in_token_out(gas_units: int, gas_price_wei: int, token_out_per_wei: float) -> int:
    """gas_units x gas_price(wei) x (token_out smallest units per wei) -> gas cost in token_out."""
    return int(gas_units * gas_price_wei * token_out_per_wei)


# --------------------------------------------------------------------------- #
# On-chain ETH->token_out price (Uniswap V3 Quoter), read via our RPC.        #
# Fills token_out_per_wei for providers that don't return token prices (0x,    #
# Binance) so their gas is normalized like everyone else's. Quoting            #
# WETH->token_out for exactly 1e18 wei yields token_out smallest units per wei #
# directly -- no USD or token-decimals lookup needed.                          #
# --------------------------------------------------------------------------- #

# Uniswap V3 QuoterV2.quoteExactInputSingle((address,address,uint256,uint24,uint160))
_QUOTER_SELECTOR = "c6a5026a"
_QUOTER_V2: dict[int, str] = {1: "0x61fFE014bA17989E743c5F6cB21bF9697530B21e"}
_WETH: dict[int, str] = {1: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"}
_FEE_TIERS = (500, 3000, 10000, 100)  # try all; most-liquid pool gives the largest output

_PRICE_TTL_S = 30.0
_price_cache: dict[tuple[int, str], tuple[float, float]] = {}


def _word(hex_no_prefix: str) -> str:
    return hex_no_prefix.rjust(64, "0")


def _encode_quote_call(weth: str, token_out: str, amount_in_wei: int, fee: int) -> str:
    return (
        "0x" + _QUOTER_SELECTOR
        + _word(weth.lower().removeprefix("0x"))
        + _word(token_out.lower().removeprefix("0x"))
        + _word(f"{amount_in_wei:x}")
        + _word(f"{fee:x}")
        + _word("0")  # sqrtPriceLimitX96 = 0 (no limit)
    )


async def fetch_token_out_per_wei(
    client: httpx.AsyncClient, rpc_urls: list[str], chain_id: int, token_out: str
) -> float | None:
    """ETH->token_out price (token_out smallest units per wei) from an on-chain Uniswap V3 quote.

    Returns 1.0 when token_out is WETH, None when unavailable (no quoter for the chain, no pool, or
    all RPCs fail) — callers then leave gas unpriced for that quote.
    """
    weth = _WETH.get(chain_id)
    quoter = _QUOTER_V2.get(chain_id)
    if not weth or not quoter:
        return None
    if token_out.lower() == weth.lower():
        return 1.0

    key = (chain_id, token_out.lower())
    now = time.monotonic()
    hit = _price_cache.get(key)
    if hit and now - hit[0] < _PRICE_TTL_S:
        return hit[1]

    for url in rpc_urls:
        if not url:
            continue
        best = 0
        for fee in _FEE_TIERS:
            try:
                resp = await client.post(
                    url,
                    json={
                        "jsonrpc": "2.0", "id": 1, "method": "eth_call",
                        "params": [{"to": quoter, "data": _encode_quote_call(weth, token_out, 10**18, fee)}, "latest"],
                    },
                )
                resp.raise_for_status()
                result = resp.json().get("result")
                if result and result != "0x":
                    best = max(best, int(result[2:66], 16))
            except (httpx.HTTPError, ValueError, KeyError):
                continue
        if best > 0:
            price = best / 1e18
            _price_cache[key] = (now, price)
            return price
    return None
