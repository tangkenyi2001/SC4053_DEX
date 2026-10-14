"""Internal router adapter: Fynd (Tycho-based).

Talks to the hosted Fynd API by default (`https://fynd-api.propellerheads.xyz/v1/{chain}/quote`),
authenticated with a raw `Authorization` header (no "Bearer " prefix). Point `FYND_BASE_URL` at a
self-hosted `fynd serve` instance (path `/v1/quote`, no auth) to run it on your own hardware.

Request shape (see docs.fynd.xyz):
    {
      "orders": [{"token_in", "token_out", "amount", "side": "sell", "sender"}],
      "options": {"encoding_options": {"slippage": "0.005"}}   # required to get executable calldata
    }

`encoding_options.slippage` is what makes Fynd return a ready-to-submit `transaction`
{to, value, data}. Fynd already reports `amount_out_net_gas` (output minus gas cost in the output
token) — exactly our ranking key — so we derive `gas_cost_in_token_out` from it directly.

NOTE on `sender`: Fynd's router pulls the input via `transfer_from(sender, ...)`. When the swap is
executed *through our AggregatorRouter*, `sender` must be the router's address (set
`AGGREGATOR_ROUTER_ADDRESS`); for direct wallet execution it is the taker. See docs/BACKLOG.md.
"""

from __future__ import annotations

from typing import Any

from app.config import FYND_CHAIN_NAMES
from app.models import NormalizedQuote, QuoteRequest, RouteHop, RouteInfo

from .base import Provider

# Placeholder used only for quote comparison when no taker/router address is available. Calldata
# encoded against this address must not be executed.
_NULL_ADDRESS = "0x0000000000000000000000000000000000000000"

# Native-coin sentinels. The rest of the stack (frontend, AggregatorRouter.NATIVE, OKX/0x/LI.FI)
# denotes the native coin with the EIP-7528 address; fynd/Tycho use the ZERO address instead and
# return `no_route_found` for the EIP-7528 one. Translate on the way out, invert on the way back so
# the frontend only ever sees the EIP-7528 sentinel. Tycho treats ETH and WETH as distinct tokens
# and bridges them with an explicit `native_wrapper` hop, so a native quote costs ~75k more gas.
_EIP7528_NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
_FYND_NATIVE = "0x0000000000000000000000000000000000000000"


def _to_fynd_token(address: str) -> str:
    """EIP-7528 native sentinel -> fynd's zero-address form. Other addresses pass through."""
    return _FYND_NATIVE if address.lower() == _EIP7528_NATIVE else address


def _from_fynd_token(address: str) -> str:
    """Invert :func:`_to_fynd_token` so route hops surface the sentinel the frontend knows."""
    return _EIP7528_NATIVE if address.lower() == _FYND_NATIVE else address


def _project_route(order: dict[str, Any]) -> RouteInfo | None:
    """Project fynd's ``route.swaps`` into the shared RouteInfo shape for the frontend.

    Fynd (Tycho) returns ``route: {swaps: [{component_id, protocol, token_in, token_out,
    amount_in, amount_out, gas_estimate, split}, ...]}``. We keep the routing-relevant fields;
    amounts are already available via the top-level quote. Defensive: any missing/odd shape
    yields None so a route mishap never breaks the quote.
    """
    route = order.get("route")
    if not isinstance(route, dict):
        return None
    swaps = route.get("swaps")
    if not isinstance(swaps, list) or not swaps:
        return None
    hops: list[RouteHop] = []
    for s in swaps:
        if not isinstance(s, dict):
            continue
        token_in = s.get("token_in")
        token_out = s.get("token_out")
        protocol = s.get("protocol")
        if not token_in or not token_out or not protocol:
            continue
        try:
            split = float(s.get("split", 1.0))
        except (TypeError, ValueError):
            split = 1.0
        hops.append(
            RouteHop(
                token_in=_from_fynd_token(token_in),
                token_out=_from_fynd_token(token_out),
                protocol=protocol,
                pool=s.get("component_id"),
                split=split,
            )
        )
    return RouteInfo(hops=hops) if hops else None


class FyndProvider(Provider):
    name = "fynd"

    @property
    def _is_hosted(self) -> bool:
        return "propellerheads" in self.settings.fynd_base_url or bool(self.settings.fynd_api_key)

    def _quote_url(self, chain_id: int) -> str:
        base = self.settings.fynd_base_url.rstrip("/")
        # Hosted gateway inserts a /{chain} segment and requires auth; self-host does not.
        chain = FYND_CHAIN_NAMES.get(chain_id, "ethereum")
        return f"{base}/v1/{chain}/quote" if self._is_hosted else f"{base}/v1/quote"

    def _headers(self) -> dict[str, str]:
        key = self.settings.fynd_api_key
        return {"Authorization": key} if key else {}

    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        sender = self.settings.router_address_for(req.chain_id) or req.taker or _NULL_ADDRESS
        slippage = f"{req.slippage_bps / 10_000}"

        resp = await self.client.post(
            self._quote_url(req.chain_id),
            headers=self._headers(),
            json={
                "orders": [
                    {
                        "token_in": _to_fynd_token(req.token_in),
                        "token_out": _to_fynd_token(req.token_out),
                        "amount": req.amount_in,
                        "side": "sell",
                        "sender": sender,
                    }
                ],
                "options": {"encoding_options": {"slippage": slippage}},
            },
        )
        resp.raise_for_status()
        order = resp.json()["orders"][0]

        if order.get("status") != "success":
            raise ValueError(f"fynd returned status={order.get('status')}")
        tx = order.get("transaction")
        if not tx:
            raise ValueError("fynd returned no transaction (encoding failed)")

        amount_out = int(order["amount_out"])
        net_gas = int(order["amount_out_net_gas"])
        gas_units = int(order["gas_estimate"])
        fynd_gas_price = int(order.get("gas_price") or 0)
        # Fynd nets gas out for us; back out its ETH->token_out price so the solver can re-apply a
        # uniform gas price. Using Fynd's OWN gas_price here keeps this price gas-price-independent.
        gas_cost = max(amount_out - net_gas, 0)
        token_out_per_wei = (
            gas_cost / (gas_units * fynd_gas_price) if gas_units and fynd_gas_price else None
        )

        return NormalizedQuote(
            provider=self.name,
            amount_out=str(amount_out),
            gas_estimate=gas_units,
            gas_cost_in_token_out=str(gas_cost),  # fallback if the solver has no gas price
            token_out_per_wei=token_out_per_wei,
            target_contract=tx["to"],
            call_data=tx["data"],
            value=str(tx.get("value", "0")),
            # Default transfer_type is transfer_from, so the spender to approve is the router itself.
            allowance_target=tx["to"],
            price_impact_bps=order.get("price_impact_bps"),
            route=_project_route(order),
        )
