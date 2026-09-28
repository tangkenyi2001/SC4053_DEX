"""External aggregator adapter: OKX DEX API.

Placeholder request/response mapping. OKX's real API requires signed headers
(OK-ACCESS-KEY / -SIGN / -TIMESTAMP / -PASSPHRASE); add that signing in ``_auth_headers`` before
going live. Docs: https://www.okx.com/web3/build/docs/waas/dex-swap
"""

from __future__ import annotations

from app.models import NormalizedQuote, QuoteRequest

from .base import Provider


class OkxProvider(Provider):
    name = "okx"

    def _auth_headers(self) -> dict[str, str]:
        # TODO: implement OKX HMAC signing using api_key/secret/passphrase.
        return {"OK-ACCESS-KEY": self.settings.okx_api_key}

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        resp = await self.client.get(
            f"{self.settings.okx_api_url}/api/v5/dex/aggregator/swap",
            params={
                "chainId": self.settings.chain_id,
                "fromTokenAddress": req.token_in,
                "toTokenAddress": req.token_out,
                "amount": req.amount_in,
                "slippage": req.slippage_bps / 10_000,
                "userWalletAddress": req.taker,
            },
            headers=self._auth_headers(),
        )
        resp.raise_for_status()
        data = resp.json()["data"][0]
        tx = data["tx"]

        return NormalizedQuote(
            provider=self.name,
            amount_out=str(data["routerResult"]["toTokenAmount"]),
            gas_estimate=int(tx.get("gas", 0)),
            target_contract=tx["to"],
            call_data=tx["data"],
            value=str(tx.get("value", "0")),
            allowance_target=data["routerResult"].get("dexContractAddress", tx["to"]),
            price_impact_bps=None,
        )
