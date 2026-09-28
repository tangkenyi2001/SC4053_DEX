"""Payload constructor: turn the winning quote into an executable response for the frontend.

The frontend sends this payload to our on-chain ``AggregatorRouter``, which enforces
``minimum_output`` and ``deadline`` before settling the provider's calldata.
"""

from __future__ import annotations

import time

from app.models import NormalizedQuote, QuoteRequest, QuoteResponse

BPS_DENOMINATOR = 10_000


def apply_slippage(expected_output: int, slippage_bps: int) -> int:
    """minimum_output = expected_output * (1 - slippage_bps/10000), floored.

    Integer math throughout to avoid float drift; the result is what the router enforces on-chain.
    """
    if not 0 <= slippage_bps <= BPS_DENOMINATOR:
        raise ValueError("slippage_bps must be between 0 and 10000")
    return expected_output * (BPS_DENOMINATOR - slippage_bps) // BPS_DENOMINATOR


def build_response(
    winner: NormalizedQuote,
    candidates: list[NormalizedQuote],
    req: QuoteRequest,
    now: int | None = None,
    minimum_output_override: int | None = None,
) -> QuoteResponse:
    expected_output = int(winner.amount_out)
    # When the backend falls back to a lower-ranked route, the enforced minimum stays anchored to the
    # user's original floor (best route * (1 - slippage)) rather than the fallback's own output — the
    # user never receives less than what they agreed to. Defaults to the winner's slippage otherwise.
    minimum_output = (
        minimum_output_override
        if minimum_output_override is not None
        else apply_slippage(expected_output, req.slippage_bps)
    )
    deadline = (now if now is not None else int(time.time())) + req.deadline_seconds

    return QuoteResponse(
        winner=winner,
        expected_output=str(expected_output),
        minimum_output=str(minimum_output),
        target_contract=winner.target_contract,
        call_data=winner.call_data,
        value=winner.value,
        deadline=deadline,
        candidates=candidates,
    )
