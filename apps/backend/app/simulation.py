"""Pre-flight route simulation: will this route actually settle on-chain right now?

The solver ranks by net output, but the top route can still revert at execution time (a stale
quote, a provider auth/liquidity failure, etc.). Rather than let the user pay gas for a revert — or
add route *selection* to the on-chain contract, which by design must only settle — the backend
simulates each ranked route best-first and returns the best one that actually executes. Routing
stays fully off-chain (see the "one architectural rule" in CLAUDE.md).

Simulation replays the provider's own call ``(target, callData, value)`` exactly as our
``AggregatorRouter`` would make it: ``from`` the router address, with the router's ETH balance
overridden so the call has the native value it needs. This is the call that actually reverts, so it
is the faithful thing to test — and it needs no ABI encoding of ``executeSwap`` and no on-chain
approvals to be in place first.

Scope: NATIVE-ETH input is fully supported (only an ETH balance override is required). ERC-20 input
additionally needs token balance + allowance storage overrides (keccak slot math), which is tracked
as a follow-up in docs/BACKLOG.md; those routes return ``None`` ("unverified") and are used as-is so
we never wrongly reject a route we couldn't check.
"""

from __future__ import annotations

import logging

import httpx

from app.models import NormalizedQuote

logger = logging.getLogger(__name__)

#: Sentinel address for native ETH (matches AggregatorRouter.NATIVE and the provider adapters).
NATIVE = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE"

#: Extra ETH (wei) to grant the simulated router on top of the call value, to cover any internal
#: accounting. 1 ETH is plenty for a gas-free eth_call.
_BALANCE_BUFFER_WEI = 10**18


def _is_native(token: str) -> bool:
    return token.lower() == NATIVE.lower()


async def route_settles(
    client: httpx.AsyncClient,
    rpc_url: str,
    router: str,
    token_in: str,
    route: NormalizedQuote,
    *,
    timeout_s: float = 3.0,
) -> bool | None:
    """Simulate the route's provider call via eth_call.

    Returns ``True`` if the call executes without reverting, ``False`` if it reverts, and ``None``
    when the route cannot be simulated here (non-native input — see module docstring) so the caller
    treats it as usable rather than rejecting it.
    """
    if not _is_native(token_in):
        # ERC-20 input needs balance + allowance state overrides (keccak slots); not yet supported.
        return None

    value = int(route.value or "0")
    call = {
        "from": router,
        "to": route.target_contract,
        "data": route.call_data,
        "value": hex(value),
    }
    # Give the router enough native balance to make the call; eth_call charges no gas.
    overrides = {router: {"balance": hex(value + _BALANCE_BUFFER_WEI)}}
    payload = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "eth_call",
        "params": [call, "latest", overrides],
    }
    try:
        resp = await client.post(rpc_url, json=payload, timeout=timeout_s)
        resp.raise_for_status()
        data = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        # Transient RPC failure — we can't confirm, so don't reject on this basis.
        logger.warning("route %s: simulation RPC error: %s", route.provider, exc)
        return None

    if "error" in data:
        logger.info("route %s: simulation reverted: %s", route.provider, data["error"].get("message"))
        return False
    return True
