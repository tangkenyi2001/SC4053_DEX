"""Internal router adapter: fynd (Tycho-based, runs on our own hardware).

fynd exposes an HTTP quote endpoint and can optionally encode the swap for execution against its
router. See docs/fynd.md. Endpoint shapes below are placeholders — confirm against your running
fynd instance and adjust the request/response mapping.
"""

from __future__ import annotations

from app.models import NormalizedQuote, QuoteRequest

from .base import Provider


class FyndProvider(Provider):
    name = "fynd"

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        resp = await self.client.post(
            f"{self.settings.fynd_url}/quote",
            json={
                "sell_token": req.token_in,
                "buy_token": req.token_out,
                "sell_amount": req.amount_in,
                "slippage_bps": req.slippage_bps,
                "taker": req.taker,
            },
        )
        resp.raise_for_status()
        data = resp.json()

        return NormalizedQuote(
            provider=self.name,
            amount_out=str(data["buy_amount"]),
            gas_estimate=int(data.get("gas_estimate", 0)),
            gas_cost_in_token_out=str(data.get("gas_cost_in_buy_token", "0")),
            target_contract=data["router"],
            call_data=data["call_data"],
            value=str(data.get("value", "0")),
            allowance_target=data.get("allowance_target", data["router"]),
            price_impact_bps=data.get("price_impact_bps"),
        )
