"""External aggregator adapter: OKX DEX API (V6).

Uses the V6 aggregator on ``web3.okx.com`` (V5 is deprecated). Auth is standard OKX HMAC-SHA256
signing over ``timestamp + method + requestPath(+body)``, sent as OK-ACCESS-* headers. A browser-ish
User-Agent is required or OKX's WAF returns HTTP 403 code 1010.

Key V6 quirks discovered against the live API:
  * chain is ``chainIndex`` (not ``chainId``); slippage is ``slippagePercent`` (percent, "0.5" = 0.5%).
  * ``/swap`` returns ``routerResult`` (amounts, gas) + ``tx`` (to/data/value) for direct execution.
  * The ERC-20 approval spender is a *separate* OKX contract (``dexContractAddress`` from
    ``/approve-transaction``), not ``tx.to``. It is stable per chain, so we fetch it once and cache.

Docs: https://web3.okx.com/build/dev-docs/dex-api/dex-get-quote
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import urllib.parse
from datetime import datetime, timezone

from app.models import NormalizedQuote, QuoteRequest

from .base import Provider

_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36"
)
_NULL_ADDRESS = "0x0000000000000000000000000000000000000000"


class OkxProvider(Provider):
    name = "okx"

    def __init__(self, *args, **kwargs) -> None:
        super().__init__(*args, **kwargs)
        # The approve spender is stable per chain but differs across chains, so cache it per
        # chain_id. (A single shared slot would hand chain B chain A's spender — this provider is a
        # long-lived singleton, so that would persist for the app's lifetime.)
        self._approve_spender: dict[int, str] = {}

    def _auth_headers(self, method: str, request_path: str, body: str = "") -> dict[str, str]:
        ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
        prehash = f"{ts}{method}{request_path}{body}"
        sign = base64.b64encode(
            hmac.new(
                self.settings.okx_api_secret.encode(), prehash.encode(), hashlib.sha256
            ).digest()
        ).decode()
        return {
            "OK-ACCESS-KEY": self.settings.okx_api_key,
            "OK-ACCESS-SIGN": sign,
            "OK-ACCESS-TIMESTAMP": ts,
            "OK-ACCESS-PASSPHRASE": self.settings.okx_api_passphrase,
            "User-Agent": _UA,
            "Content-Type": "application/json",
        }

    async def _get(self, path: str, params: dict[str, str]) -> list[dict]:
        # Sign the exact request path (incl. query string) we send.
        request_path = f"{path}?{urllib.parse.urlencode(params)}"
        resp = await self.client.get(
            self.settings.okx_api_url.rstrip("/") + request_path,
            headers=self._auth_headers("GET", request_path),
        )
        resp.raise_for_status()
        payload = resp.json()
        if payload.get("code") != "0":
            raise ValueError(f"okx error {payload.get('code')}: {payload.get('msg')}")
        return payload["data"]

    async def _approval_spender(self, chain_id: int, token: str, amount: str) -> str:
        if chain_id not in self._approve_spender:
            data = await self._get(
                "/api/v6/dex/aggregator/approve-transaction",
                {
                    "chainIndex": str(chain_id),
                    "tokenContractAddress": token,
                    "approveAmount": amount,
                },
            )
            self._approve_spender[chain_id] = data[0]["dexContractAddress"]
        return self._approve_spender[chain_id]

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        user = self.settings.router_address_for(req.chain_id) or req.taker or _NULL_ADDRESS
        data = await self._get(
            "/api/v6/dex/aggregator/swap",
            {
                "chainIndex": str(req.chain_id),
                "amount": req.amount_in,
                "fromTokenAddress": req.token_in,
                "toTokenAddress": req.token_out,
                "slippagePercent": f"{req.slippage_bps / 100}",
                "userWalletAddress": user,
            },
        )
        d = data[0]
        rr = d["routerResult"]
        tx = d["tx"]

        return NormalizedQuote(
            provider=self.name,
            amount_out=str(rr["toTokenAmount"]),
            gas_estimate=int(rr.get("estimateGasFee") or tx.get("gas") or 0),
            # OKX gives no net-of-gas figure, but returns USD unit prices we can price gas with.
            token_out_per_wei=_token_out_per_wei(rr),
            target_contract=tx["to"],
            call_data=tx["data"],
            value=str(tx.get("value", "0")),
            allowance_target=await self._approval_spender(req.chain_id, req.token_in, req.amount_in),
            price_impact_bps=_pct_to_bps(rr.get("priceImpactPercent")),
        )


def _pct_to_bps(pct: str | None) -> int | None:
    if pct in (None, ""):
        return None
    try:
        return round(float(pct) * 100)
    except (TypeError, ValueError):
        return None


def _eth_usd(router_result: dict) -> float | None:
    """ETH's USD price from whichever side of the swap is ETH/WETH (gas is paid in ETH, not token_in).

    Returns None for pairs that don't involve ETH/WETH — OKX's quote carries no standalone ETH price,
    so we can't price gas for those and the solver falls back (documented in docs/BACKLOG.md M1).
    """
    for side in ("fromToken", "toToken"):
        token = router_result.get(side, {})
        if token.get("tokenSymbol") in ("ETH", "WETH"):
            try:
                return float(token["tokenUnitPrice"])
            except (KeyError, TypeError, ValueError):
                return None
    return None


def _token_out_per_wei(router_result: dict) -> float | None:
    """token_out smallest units per 1 wei of ETH, from OKX's USD unit prices.

    per wei = (eth_usd / 1e18) / (token_out_usd / 10**decimals).
    """
    eth_usd = _eth_usd(router_result)
    try:
        out = router_result["toToken"]
        out_usd = float(out["tokenUnitPrice"])
        decimals = int(out["decimal"])
    except (KeyError, TypeError, ValueError):
        return None
    if not eth_usd or eth_usd <= 0 or out_usd <= 0:
        return None
    return (eth_usd / out_usd) * (10**decimals) / 1e18
