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
) -> BridgeQuote | None:
    """Run one bridge provider under a timeout. Returns None on timeout/any error (never raises)."""
    try:
        return await asyncio.wait_for(provider.get_bridge_quote(req), timeout=timeout_s)
    except TimeoutError:
        logger.warning("bridge provider %s timed out after %.3fs", provider.name, timeout_s)
        return None
    except Exception:  # noqa: BLE001 - one bad provider must not fail the race
        logger.exception("bridge provider %s failed", provider.name)
        return None


def rank_bridges(quotes: list[BridgeQuote]) -> list[BridgeQuote]:
    """Best-first by guaranteed destination output (min_amount_out). Tie-break by provider name."""
    return sorted(quotes, key=lambda q: (-int(q.min_amount_out), q.provider))


async def solve_bridge(
    providers: list[BridgeProvider], req: BridgeRequest, timeout_s: float
) -> list[BridgeQuote]:
    """Race bridge providers and rank by guaranteed output. Best is ``result[0]``."""
    results = await asyncio.gather(*(_quote_with_timeout(p, req, timeout_s) for p in providers))
    return rank_bridges([q for q in results if q is not None])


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
        from_chain_id=req.from_chain_id,
        to_chain_id=req.to_chain_id,
        candidates=candidates,
    )
