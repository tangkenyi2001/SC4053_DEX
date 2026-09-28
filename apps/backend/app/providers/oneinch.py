"""External aggregator adapter: 1inch Swap API (v6).

Placeholder request/response mapping. Requires a bearer API key. Docs:
https://portal.1inch.dev/documentation/apis/swap/classic-swap/quickstart
"""

from __future__ import annotations

from app.models import NormalizedQuote, QuoteRequest

from .base import Provider


class OneInchProvider(Provider):
    name = "1inch"

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        resp = await self.client.get(
            f"{self.settings.oneinch_api_url}/swap/v6.0/{self.settings.chain_id}/swap",
            params={
                "src": req.token_in,
                "dst": req.token_out,
                "amount": req.amount_in,
                "from": req.taker,
                "slippage": req.slippage_bps / 100,  # 1inch expects percent
                "disableEstimate": "true",
            },
            headers={"Authorization": f"Bearer {self.settings.oneinch_api_key}"},
        )
        resp.raise_for_status()
        data = resp.json()
        tx = data["tx"]

        return NormalizedQuote(
            provider=self.name,
            amount_out=str(data["dstAmount"]),
            gas_estimate=int(tx.get("gas", 0)),
            target_contract=tx["to"],
            call_data=tx["data"],
            value=str(tx.get("value", "0")),
            allowance_target=tx["to"],
            price_impact_bps=None,
        )
