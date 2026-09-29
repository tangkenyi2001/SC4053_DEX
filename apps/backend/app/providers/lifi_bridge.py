"""Cross-chain bridge adapter: LI.FI (li.quest).

Same GET {base}/v1/quote as the swap adapter, but with fromChain != toChain (and often a different
token on each side). LI.FI aggregates 20+ bridges and returns a ready-to-submit
``transactionRequest`` plus ``estimate.toAmountMin`` (the guaranteed output, enforced by the bridge's
own contract) and ``tool`` (which bridge it chose).

Execution is DIRECT from the user's wallet — we do NOT route bridges through AggregatorRouter,
because a source-chain contract cannot verify a destination-chain minOut (see docs/BACKLOG.md). The
slippage floor lives in LI.FI's calldata (``toAmountMin``); we surface it as the guarantee.
"""

from __future__ import annotations

from typing import Any

from app.models import BridgeQuote, BridgeRequest

from .base import BridgeProvider
from .lifi import _to_int

_NULL_ADDRESS = "0x0000000000000000000000000000000000000000"


def _f(value: Any) -> float | None:
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _sum_usd(costs: Any) -> float | None:
    """Sum the USD amounts of a LI.FI gasCosts / feeCosts list, or None if empty/unparseable."""
    if not isinstance(costs, list) or not costs:
        return None
    total = 0.0
    seen = False
    for c in costs:
        usd = _f(c.get("amountUSD")) if isinstance(c, dict) else None
        if usd is not None:
            total += usd
            seen = True
    return total if seen else None


class LifiBridgeProvider(BridgeProvider):
    name = "lifi"

    def _headers(self) -> dict[str, str]:
        return {"x-lifi-api-key": self.settings.lifi_api_key} if self.settings.lifi_api_key else {}

    async def get_bridge_quote(self, req: BridgeRequest) -> BridgeQuote:
        # Bridges execute directly from the wallet, so the sender/recipient is the taker — never the
        # router (which only exists on the source chain and can't take custody across chains).
        taker = req.taker or _NULL_ADDRESS
        resp = await self.client.get(
            f"{self.settings.lifi_api_url.rstrip('/')}/v1/quote",
            params={
                "fromChain": req.from_chain_id,
                "toChain": req.to_chain_id,
                "fromToken": req.token_in,
                "toToken": req.token_out,
                "fromAmount": req.amount_in,
                "fromAddress": taker,
                "toAddress": taker,
                "slippage": req.slippage_bps / 10_000,
                "integrator": self.settings.lifi_integrator,
            },
            headers=self._headers(),
        )
        resp.raise_for_status()
        data = resp.json()

        estimate = data["estimate"]
        tx = data["transactionRequest"]
        to_amount = str(estimate["toAmount"])

        return BridgeQuote(
            provider=self.name,
            tool=data.get("tool"),
            from_chain_id=req.from_chain_id,
            to_chain_id=req.to_chain_id,
            amount_out=to_amount,
            # toAmountMin is the on-chain-enforced floor; fall back to gross if absent.
            min_amount_out=str(estimate.get("toAmountMin") or to_amount),
            from_amount_usd=_f(estimate.get("fromAmountUSD")),
            to_amount_usd=_f(estimate.get("toAmountUSD")),
            gas_cost_usd=_sum_usd(estimate.get("gasCosts")),
            fee_cost_usd=_sum_usd(estimate.get("feeCosts")),
            estimated_duration_s=_int_or_none(estimate.get("executionDuration")),
            target_contract=tx["to"],
            call_data=tx["data"],
            value=str(_to_int(tx.get("value"))),
            allowance_target=estimate.get("approvalAddress") or tx["to"],
        )


def _int_or_none(value: Any) -> int | None:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None
