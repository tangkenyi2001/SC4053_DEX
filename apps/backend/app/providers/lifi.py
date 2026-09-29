"""External aggregator adapter: LI.FI (li.quest).

GET {base}/v1/quote returns a ready-to-submit ``transactionRequest`` plus an ``estimate`` with the
output amount, the ``approvalAddress`` (ERC-20 spender), and rich USD pricing we use to derive
``token_out_per_wei`` for uniform gas normalization. Works keyless; an ``x-lifi-api-key`` header
raises rate limits. Same-chain swaps only here (fromChain == toChain). Docs: https://docs.li.fi
"""

from __future__ import annotations

from app.models import NormalizedQuote, QuoteRequest

from .base import Provider

_NULL_ADDRESS = "0x0000000000000000000000000000000000000000"


def _to_int(value: str | int | None) -> int:
    """Parse a decimal or 0x-hex string (LI.FI returns value/gasLimit as hex) to int."""
    if value is None:
        return 0
    if isinstance(value, int):
        return value
    return int(value, 16) if value.startswith("0x") else int(value)


class LifiProvider(Provider):
    name = "lifi"

    def _headers(self) -> dict[str, str]:
        return {"x-lifi-api-key": self.settings.lifi_api_key} if self.settings.lifi_api_key else {}

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        from_address = self.settings.router_address_for(req.chain_id) or req.taker or _NULL_ADDRESS
        resp = await self.client.get(
            f"{self.settings.lifi_api_url.rstrip('/')}/v1/quote",
            params={
                # Same-chain swaps only on this endpoint; cross-chain bridging is Phase 3.
                "fromChain": req.chain_id,
                "toChain": req.chain_id,
                "fromToken": req.token_in,
                "toToken": req.token_out,
                "fromAmount": req.amount_in,
                "fromAddress": from_address,
                "slippage": req.slippage_bps / 10_000,
                "integrator": self.settings.lifi_integrator,
            },
            headers=self._headers(),
        )
        resp.raise_for_status()
        data = resp.json()

        estimate = data["estimate"]
        tx = data["transactionRequest"]

        return NormalizedQuote(
            provider=self.name,
            amount_out=str(estimate["toAmount"]),
            gas_estimate=sum(int(g.get("estimate") or 0) for g in estimate.get("gasCosts", [])),
            token_out_per_wei=_token_out_per_wei(data),
            target_contract=tx["to"],
            call_data=tx["data"],
            value=str(_to_int(tx.get("value"))),
            allowance_target=estimate.get("approvalAddress") or tx["to"],
            price_impact_bps=_price_impact_bps(estimate),
        )


def _token_out_per_wei(data: dict) -> float | None:
    """token_out smallest units per 1 wei of ETH, from LI.FI's USD prices."""
    try:
        gas_token = data["estimate"]["gasCosts"][0]["token"]
        eth_usd = float(gas_token["priceUSD"])
        out = data["action"]["toToken"]
        out_usd = float(out["priceUSD"])
        decimals = int(out["decimals"])
    except (KeyError, IndexError, TypeError, ValueError):
        return None
    if eth_usd <= 0 or out_usd <= 0:
        return None
    return (eth_usd / out_usd) * (10**decimals) / 1e18


def _price_impact_bps(estimate: dict) -> int | None:
    """Approximate price impact from input vs output USD value (excludes gas)."""
    try:
        from_usd = float(estimate["fromAmountUSD"])
        to_usd = float(estimate["toAmountUSD"])
    except (KeyError, TypeError, ValueError):
        return None
    if from_usd <= 0:
        return None
    return max(round((from_usd - to_usd) / from_usd * 10_000), 0)
