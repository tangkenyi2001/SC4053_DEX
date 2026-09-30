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

from app.config import APPROVED_TARGETS
from app.models import NormalizedQuote, QuoteRequest
from app.pricing import gas_cost_in_token_out
from app.providers.base import Provider

logger = logging.getLogger(__name__)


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


def enrich_net_output(
    quote: NormalizedQuote,
    gas_price_wei: int = 0,
    fallback_token_out_per_wei: float | None = None,
) -> NormalizedQuote:
    """Populate ``gas_cost_in_token_out`` and ``net_output`` using one uniform gas price.

    The ETH->token_out price is the adapter's own ``token_out_per_wei`` when present, else the
    ``fallback_token_out_per_wei`` (our on-chain Uniswap quote) — so providers that don't return
    token prices (0x, Binance) still get gas-normalized. Gas cost is
    ``gas_units x gas_price_wei x price``, the same ``gas_price_wei`` for every provider, so only
    their differing gas *units* and outputs move the ranking. If no price is available, any
    ``gas_cost_in_token_out`` the adapter supplied is used, else 0. Net output is clamped at 0 so a
    gas cost exceeding the output can never wrap around and out-rank a genuinely positive route.
    """
    price = quote.token_out_per_wei if quote.token_out_per_wei is not None else fallback_token_out_per_wei
    if price is not None:
        gas_cost = gas_cost_in_token_out(quote.gas_estimate, gas_price_wei, price)
    else:
        gas_cost = int(quote.gas_cost_in_token_out or "0")

    net = int(quote.amount_out) - gas_cost
    return quote.model_copy(
        update={
            "gas_cost_in_token_out": str(max(gas_cost, 0)),
            "net_output": str(max(net, 0)),
        }
    )


def rank(quotes: list[NormalizedQuote]) -> list[NormalizedQuote]:
    """Sort quotes best-first by net output. Deterministic tie-break by provider name."""
    return sorted(quotes, key=lambda q: (-int(q.net_output), q.provider))


def filter_executable(quotes: list[NormalizedQuote], chain_id: int) -> list[NormalizedQuote]:
    """Drop quotes the router can't settle: the target must be an allowlisted contract for the chain.

    A route whose ``target`` isn't allowlisted would revert on-chain (``TargetNotApproved`` / the
    ``target == token`` guard) — e.g. 0x settles WETH<->ETH via the WETH contract itself. Such a
    route must never be offered as the winner. If the chain has no allowlist, or filtering would
    leave nothing, pass the quotes through unchanged (transparency over an empty response).
    """
    allowed = APPROVED_TARGETS.get(chain_id)
    if not allowed:
        return quotes
    executable = [q for q in quotes if q.target_contract.lower() in allowed]
    return executable or quotes


async def solve(
    providers: list[Provider],
    req: QuoteRequest,
    timeout_s: float,
    gas_price_wei: int = 0,
    fallback_token_out_per_wei: float | None = None,
) -> list[NormalizedQuote]:
    """Full pipeline: race -> enrich net output (uniform gas price) -> rank. Best is ``result[0]``."""
    raw = await race_quotes(providers, req, timeout_s)
    enriched = [enrich_net_output(q, gas_price_wei, fallback_token_out_per_wei) for q in raw]
    return rank(enriched)
