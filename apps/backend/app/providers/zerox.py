"""External aggregator adapter: 0x Swap API v2 (allowance-holder flow).

GET {base}/swap/allowance-holder/quote with headers ``0x-api-key`` and ``0x-version: v2``.
The allowance-holder flow returns a ready-to-submit ``transaction`` and, when an approval is needed,
``issues.allowance.spender`` — the contract the taker approves (a plain ERC-20 approve, no Permit2
signature). Docs: https://0x.org/docs/  (key at https://dashboard.0x.org)
"""

from __future__ import annotations

from app.models import NormalizedQuote, QuoteRequest

from .base import Provider

_NULL_ADDRESS = "0x0000000000000000000000000000000000000000"


class ZeroExProvider(Provider):
    name = "0x"

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        taker = self.settings.aggregator_router_address or req.taker or _NULL_ADDRESS
        resp = await self.client.get(
            f"{self.settings.zerox_api_url.rstrip('/')}/swap/allowance-holder/quote",
            params={
                "chainId": self.settings.chain_id,
                "sellToken": req.token_in,
                "buyToken": req.token_out,
                "sellAmount": req.amount_in,
                "taker": taker,
                "slippageBps": req.slippage_bps,
            },
            headers={"0x-api-key": self.settings.zerox_api_key, "0x-version": "v2"},
        )
        resp.raise_for_status()
        data = resp.json()

        # v2 returns liquidityAvailable=false (200) when no route exists.
        if not data.get("liquidityAvailable", True):
            raise ValueError("0x: no liquidity available")
        tx = data.get("transaction")
        if not tx:
            raise ValueError("0x: no transaction in quote")

        # Approve the allowance spender if one is required; else nothing to approve (native sell).
        allowance = (data.get("issues") or {}).get("allowance") or {}
        allowance_target = allowance.get("spender") or tx["to"]

        return NormalizedQuote(
            provider=self.name,
            amount_out=str(data["buyAmount"]),
            gas_estimate=int(tx.get("gas") or 0),
            # 0x doesn't return token USD prices, so gas can't be priced into token_out here;
            # left None so the solver's ETH/USD feed (BACKLOG M1) can normalize it later.
            token_out_per_wei=None,
            target_contract=tx["to"],
            call_data=tx["data"],
            value=str(tx.get("value", "0")),
            allowance_target=allowance_target,
            price_impact_bps=None,
        )
