"""Parallel provider race + net-output ranking.

Design goals (mirrors docs/architecture.md):
  * Fan out to every provider concurrently and bound the whole race by a per-provider timeout so a
    single slow or failing upstream can never block the response.
  * Rank surviving quotes by NET output, not gross output:

        net_output = amount_out - gas_cost_in_token_out

    Both sides are in ``token_out`` smallest units, so the comparison is apples-to-apples. Using
    gross ``amount_out`` would wrongly prefer a route that outputs marginally more but costs far
    more gas to execute.

Functions here are kept pure/injectable so they can be unit tested without real HTTP.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable

from app.models import NormalizedQuote, QuoteRequest
from app.providers.base import Provider

logger = logging.getLogger(__name__)

# Given a quote, return its gas cost expressed in token_out smallest units.
GasCostFn = Callable[[NormalizedQuote], int]


async def _quote_with_timeout(
    provider: Provider, req: QuoteRequest, timeout_s: float
) -> NormalizedQuote | None:
    """Run one provider under a timeout. Returns None on timeout or any error (never raises)."""
    try:
        return await asyncio.wait_for(provider.get_quote(req), timeout=timeout_s)
    except TimeoutError:
        logger.warning("provider %s timed out after %.3fs", provider.name, timeout_s)
        return None
    except Exception:  # noqa: BLE001 - one bad provider must not fail the race
        logger.exception("provider %s failed", provider.name)
        return None


async def race_quotes(
    providers: list[Provider], req: QuoteRequest, timeout_s: float
) -> list[NormalizedQuote]:
    """Query all providers in parallel; return only the ones that answered in time."""
    results = await asyncio.gather(
        *(_quote_with_timeout(p, req, timeout_s) for p in providers)
    )
    return [q for q in results if q is not None]


def enrich_net_output(quote: NormalizedQuote, gas_cost_fn: GasCostFn | None = None) -> NormalizedQuote:
    """Populate ``gas_cost_in_token_out`` and ``net_output`` on a quote.

    A provider-supplied non-zero ``gas_cost_in_token_out`` is treated as authoritative; otherwise
    ``gas_cost_fn`` (if given) computes it. Net output is clamped at 0 so a gas cost exceeding the
    output can never rank above a genuinely positive route via integer wraparound.
    """
    supplied = int(quote.gas_cost_in_token_out or "0")
    if supplied > 0:
        gas_cost = supplied
    elif gas_cost_fn is not None:
        gas_cost = gas_cost_fn(quote)
    else:
        gas_cost = 0

    net = int(quote.amount_out) - gas_cost
    return quote.model_copy(
        update={
            "gas_cost_in_token_out": str(gas_cost),
            "net_output": str(max(net, 0)),
        }
    )


def rank(quotes: list[NormalizedQuote]) -> list[NormalizedQuote]:
    """Sort quotes best-first by net output. Deterministic tie-break by provider name."""
    return sorted(quotes, key=lambda q: (-int(q.net_output), q.provider))


async def solve(
    providers: list[Provider],
    req: QuoteRequest,
    timeout_s: float,
    gas_cost_fn: GasCostFn | None = None,
) -> list[NormalizedQuote]:
    """Full pipeline: race -> enrich net output -> rank. Best quote is ``result[0]``."""
    raw = await race_quotes(providers, req, timeout_s)
    enriched = [enrich_net_output(q, gas_cost_fn) for q in raw]
    return rank(enriched)
