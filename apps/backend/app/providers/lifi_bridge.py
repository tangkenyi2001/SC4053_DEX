"""Cross-chain bridge adapter: LI.FI (li.quest).

Same GET {base}/v1/quote as the swap adapter, but with fromChain != toChain (and often a different
token on each side). LI.FI aggregates 20+ bridges and returns a ready-to-submit
``transactionRequest`` plus ``estimate.toAmountMin`` (the guaranteed output, enforced by the bridge's
own contract) and ``tool`` (which bridge it chose).

The slippage floor always lives in LI.FI's calldata (``toAmountMin``); a source-chain contract can
never verify a destination-chain minOut, so we surface that as the guarantee. Settlement runs one of
two ways, chosen by whether a router is configured for the source chain:

* **Router mode** — the caller LI.FI builds calldata for is our AggregatorRouter (``fromAddress`` =
  router), while the recipient on the destination chain stays the user (``toAddress`` = taker). We
  quote for the post-fee amount (``bridge_amount`` = amount_in − fee) so the calldata's ``fromAmount``
  matches exactly what the router approves and forwards. The router adds an on-chain target allowlist
  and an optional input-side fee.
* **Direct mode** (fallback) — ``fromAddress`` = ``toAddress`` = taker; the wallet calls the bridge
  contract directly. ``bridge_amount`` == amount_in, fee = 0.

See docs/BACKLOG.md.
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
        taker = req.taker or _NULL_ADDRESS
        router = self.settings.router_address_for(req.from_chain_id)

        if router:
            # Router mode: the router is the on-chain caller (fromAddress); the user still receives on
            # the destination chain (toAddress). Skim the input-side fee off the amount we quote so the
            # calldata's fromAmount == what the router approves/forwards (bridge_amount).
            amount_in = int(req.amount_in)
            fee = amount_in * self.settings.router_fee_bps // 10_000
            bridge_amount = amount_in - fee
            from_address = router
            to_address = taker
        else:
            # Direct mode: the wallet is both sender and recipient; nothing is skimmed.
            fee = 0
            bridge_amount = int(req.amount_in)
            from_address = taker
            to_address = taker

        params: dict[str, Any] = {
            "fromChain": req.from_chain_id,
            "toChain": req.to_chain_id,
            "fromToken": req.token_in,
            "toToken": req.token_out,
            "fromAmount": str(bridge_amount),
            "fromAddress": from_address,
            "toAddress": to_address,
            "slippage": req.slippage_bps / 10_000,
            "integrator": self.settings.lifi_integrator,
        }
        # Exclude bridges whose calldata expires off-chain (e.g. Relay) so a wallet that delays
        # broadcast (Smart Transactions) doesn't submit a stale deposit that reverts. See config.
        if self.settings.lifi_deny_bridges.strip():
            params["denyBridges"] = self.settings.lifi_deny_bridges.strip()

        resp = await self.client.get(
            f"{self.settings.lifi_api_url.rstrip('/')}/v1/quote",
            params=params,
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
            router_address=router or None,
            bridge_amount=str(bridge_amount),
            fee=str(fee),
        )


def _int_or_none(value: Any) -> int | None:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return None
