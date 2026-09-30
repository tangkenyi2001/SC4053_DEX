"""Cross-chain bridge engine: race bridge providers, rank by guaranteed output.

Mirrors the swap solver's bounded parallel race, but the ranking key is different. For a bridge:
  * output lands on the destination chain and gas is paid on the source chain in the source's native
    token, so the swap solver's ``net = amount_out - gas_cost_in_token_out`` (single-chain) doesn't
    apply;
  * LI.FI's ``toAmount`` is already net of bridge fees, and ``toAmountMin`` is the on-chain-enforced
    floor. So we rank on ``min_amount_out`` (the guaranteed destination output) — the conservative,
    apples-to-apples key across providers for the same requested dest token.
"""

from __future__ import annotations

import asyncio
import logging

import httpx

from app.config import Settings
from app.models import BridgeQuote, BridgeRequest, BridgeResponse
from app.providers.base import BridgeProvider
from app.providers.lifi_bridge import LifiBridgeProvider

logger = logging.getLogger(__name__)


def build_bridge_providers(settings: Settings, client: httpx.AsyncClient) -> list[BridgeProvider]:
    """Instantiate every configured bridge provider. Extend to add sources (e.g. OKX cross-chain)."""
    return [LifiBridgeProvider(settings, client)]


async def _quote_with_timeout(
    provider: BridgeProvider, req: BridgeRequest, timeout_s: float
) -> tuple[BridgeQuote | None, Exception | None]:
    """Run one bridge provider under a timeout. Returns (quote, None) or (None, error); never raises.

    The error is kept (not just logged) so the endpoint can tell a genuine no-route apart from an
    upstream problem like provider rate-limiting.
    """
    try:
        return await asyncio.wait_for(provider.get_bridge_quote(req), timeout=timeout_s), None
    except TimeoutError as e:
        logger.warning("bridge provider %s timed out after %.3fs", provider.name, timeout_s)
        return None, e
    except Exception as e:  # noqa: BLE001 - one bad provider must not fail the race
        logger.exception("bridge provider %s failed", provider.name)
        return None, e


def rank_bridges(quotes: list[BridgeQuote]) -> list[BridgeQuote]:
    """Best-first by guaranteed destination output (min_amount_out). Tie-break by provider name."""
    return sorted(quotes, key=lambda q: (-int(q.min_amount_out), q.provider))


async def solve_bridge(
    providers: list[BridgeProvider], req: BridgeRequest, timeout_s: float
) -> tuple[list[BridgeQuote], list[Exception]]:
    """Race bridge providers; return (ranked quotes, provider errors). Best is ``quotes[0]``."""
    results = await asyncio.gather(*(_quote_with_timeout(p, req, timeout_s) for p in providers))
    quotes = [q for q, _ in results if q is not None]
    errors = [e for _, e in results if e is not None]
    return rank_bridges(quotes), errors


def is_rate_limited(errors: list[Exception]) -> bool:
    """True if a provider failed with HTTP 429 — so the endpoint can say so instead of 'no route'."""
    return any(
        isinstance(e, httpx.HTTPStatusError) and e.response.status_code == 429 for e in errors
    )


def build_bridge_response(
    winner: BridgeQuote, candidates: list[BridgeQuote], req: BridgeRequest
) -> BridgeResponse:
    return BridgeResponse(
        winner=winner,
        expected_output=winner.amount_out,
        minimum_output=winner.min_amount_out,
        target_contract=winner.target_contract,
        call_data=winner.call_data,
        value=winner.value,
        allowance_target=winner.allowance_target,
        router_address=winner.router_address,
        bridge_amount=winner.bridge_amount,
        fee=winner.fee,
        from_chain_id=req.from_chain_id,
        to_chain_id=req.to_chain_id,
        candidates=candidates,
    )
