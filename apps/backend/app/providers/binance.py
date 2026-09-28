"""External aggregator adapter: Binance Web3 Wallet Trading API (aggregated on-chain swaps).

Uses the single-call ``/api/v1/dex/aggregator/quote-and-swap`` endpoint, which returns the priced
route plus ready-to-submit calldata. Auth is Binance's Web3 scheme: an ``X-OC-*`` header set with an
HMAC-SHA256 signature over ``timestamp + METHOD + <url-path> + "?" + query`` (the url-path includes
the ``/build`` base prefix). Base URL: https://web3.binance.com/build

Verified against Binance's own SDK/connector source (binance-web3-connector-python). ``quote-and-swap``
requires a ``vendor`` (defaults to LiquidMesh here); for full multi-vendor aggregation switch to the
two-step /quote + /swap flow. Docs: https://web3.binance.com/en/dev-docs
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import urllib.parse
from datetime import datetime, timezone

from app.models import NormalizedQuote, QuoteRequest

from .base import Provider

_NULL_ADDRESS = "0x0000000000000000000000000000000000000000"
_ENDPOINT = "/api/v1/dex/aggregator/quote-and-swap"
_DEFAULT_VENDOR = "LiquidMesh"


def _iso_8601() -> str:
    now = datetime.now(timezone.utc)
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


class BinanceProvider(Provider):
    name = "binance"

    def _signed_path(self) -> str:
        # The signature covers the full URL path, including the base's /build prefix.
        base_path = urllib.parse.urlparse(self.settings.binance_api_url).path.rstrip("/")
        return f"{base_path}{_ENDPOINT}"

    def _sign(self, query: str, timestamp: str) -> str:
        pre_hash = f"{timestamp}GET{self._signed_path()}?{query}"
        return base64.b64encode(
            hmac.new(
                self.settings.binance_api_secret.encode(), pre_hash.encode(), hashlib.sha256
            ).digest()
        ).decode()

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        wallet = self.settings.aggregator_router_address or req.taker or _NULL_ADDRESS
        params = {
            "binanceChainId": str(self.settings.chain_id),
            "amount": req.amount_in,
            "fromTokenAddress": req.token_in,
            "toTokenAddress": req.token_out,
            "userWalletAddress": wallet,
            "vendor": self.settings.binance_vendor or _DEFAULT_VENDOR,
            "slippagePercent": f"{req.slippage_bps / 100}",
        }
        query = urllib.parse.urlencode(params)
        timestamp = _iso_8601()
        headers = {
            "X-OC-APIKEY": self.settings.binance_api_key,
            "X-OC-TIMESTAMP": timestamp,
            "X-OC-SIGN": self._sign(query, timestamp),
            "X-OC-RECV-WINDOW": "15000",
            "X-OC-NONCE": "",
        }

        resp = await self.client.get(
            f"{self.settings.binance_api_url.rstrip('/')}{_ENDPOINT}?{query}", headers=headers
        )
        resp.raise_for_status()
        payload = resp.json()

        data = payload.get("data")
        if not data:
            raise ValueError(f"binance error {payload.get('code')}: {payload.get('message')}")
        rr = data.get("routerResult") or {}
        tx = data.get("tx") or {}
        if not tx.get("to") or not tx.get("data"):
            raise ValueError("binance: no transaction calldata in response")

        return NormalizedQuote(
            provider=self.name,
            amount_out=str(rr["toTokenAmount"]),
            gas_estimate=int(rr.get("estimateGasFee") or tx.get("gas") or 0),
            token_out_per_wei=_token_out_per_wei(rr),
            target_contract=tx["to"],
            call_data=tx["data"],
            value=str(tx.get("value", "0")),
            # Approve the swap contract. (routerResult.router is a route-path string, not an address.)
            # If execution needs a distinct spender, fetch it from /api/v1/dex/aggregator/approve-transaction.
            allowance_target=tx["to"],
            price_impact_bps=_pct_to_bps(rr.get("priceImpactPercent")),
        )


def _pct_to_bps(pct: str | None) -> int | None:
    if pct in (None, ""):
        return None
    try:
        return round(float(pct) * 100)
    except (TypeError, ValueError):
        return None


def _token_out_per_wei(router_result: dict) -> float | None:
    """token_out smallest units per 1 wei of ETH, from Binance's token USD prices (if present)."""
    for side in ("fromToken", "toToken"):
        tok = router_result.get(side, {})
        if (tok.get("symbol") or "").upper() in ("ETH", "WETH"):
            eth_usd_src = tok
            break
    else:
        return None
    out = router_result.get("toToken", {})
    try:
        eth_usd = float(eth_usd_src.get("priceUSD") or eth_usd_src.get("tokenUnitPrice"))
        out_usd = float(out.get("priceUSD") or out.get("tokenUnitPrice"))
        decimals = int(out.get("decimals") or out.get("decimal"))
    except (TypeError, ValueError):
        return None
    if eth_usd <= 0 or out_usd <= 0:
        return None
    return (eth_usd / out_usd) * (10**decimals) / 1e18
