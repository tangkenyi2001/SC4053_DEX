"""Pydantic request/response models shared across the API and solver.

Keep these in sync with the frontend types in ``apps/frontend/src/types/quote.ts``.

All token amounts are integer strings in the token's smallest unit (wei-like), so we never lose
precision to floating point. Do NOT change these to numbers.
"""

from __future__ import annotations

from pydantic import BaseModel, Field


class QuoteRequest(BaseModel):
    token_in: str = Field(..., description="ERC-20 address of the input token")
    token_out: str = Field(..., description="ERC-20 address of the output token")
    amount_in: str = Field(..., description="Input amount, in token_in smallest units")
    chain_id: int = Field(
        1, description="EVM chain the swap executes on (1 ETH / 42161 Arbitrum / 8453 Base / 56 BSC)"
    )
    slippage_bps: int = Field(50, ge=0, le=10_000, description="Slippage tolerance in basis points")
    deadline_seconds: int = Field(
        1800,
        gt=0,
        description=(
            "Seconds from now until the tx expires. The router enforces this absolute deadline, so it "
            "must outlast the wallet's build->broadcast window (MetaMask Smart Transactions + Blockaid "
            "review can add minutes); 30 min default avoids spurious DeadlineExpired reverts."
        ),
    )
    taker: str | None = Field(None, description="Wallet address that will execute the swap")


class RouteHop(BaseModel):
    """One swap in a Tycho/fynd route (projected from fynd's ``route.swaps``).

    Only route-transparent providers (fynd/Tycho) populate this; external aggregators
    return opaque calldata and omit it. Mirrors ``RouteHop`` in the frontend types.
    """

    token_in: str
    token_out: str
    token_in_symbol: str | None = None
    token_out_symbol: str | None = None
    protocol: str = Field(..., description="Protocol/pool family, e.g. 'uniswap_v3'")
    pool: str | None = Field(None, description="Pool / component identifier")
    split: float = Field(1.0, description="Fraction of the input routed through this hop, 0..1")


class RouteInfo(BaseModel):
    """A provider's full on-chain path, as an ordered list of hops."""

    hops: list[RouteHop] = Field(default_factory=list)


class NormalizedQuote(BaseModel):
    """A single provider's quote, normalized to a common shape for ranking."""

    provider: str
    amount_out: str = Field(..., description="Gross output amount, in token_out smallest units")
    gas_estimate: int = Field(..., description="Estimated gas units for the swap")
    gas_cost_in_token_out: str = Field(
        "0", description="Gas cost in token_out smallest units (computed by the solver)"
    )
    net_output: str = Field(
        "0", description="amount_out - gas_cost_in_token_out (the ranking key)"
    )
    token_out_per_wei: float | None = Field(
        None,
        description=(
            "ETH->token_out price: token_out smallest units per 1 wei of ETH. Gas-price-independent, "
            "supplied by the adapter. The solver multiplies it by a single uniform gas price so gas "
            "cost is comparable across providers. None means the adapter could not price it."
        ),
    )
    target_contract: str = Field(..., description="Contract the swap calldata is executed against")
    call_data: str = Field(..., description="Pre-built calldata for the swap")
    value: str = Field("0", description="Native value (wei) to send with the call")
    allowance_target: str = Field(
        ..., description="Contract that must be approved to spend token_in"
    )
    price_impact_bps: int | None = Field(None, description="Price impact in basis points")
    route: RouteInfo | None = Field(
        None,
        description=(
            "On-chain routing path (hops across pools with split fractions). Populated only by "
            "route-transparent providers (fynd/Tycho); None for opaque external aggregators."
        ),
    )


class QuoteResponse(BaseModel):
    """The winning route plus every candidate, for quote transparency in the UI."""

    winner: NormalizedQuote
    expected_output: str = Field(..., description="Winner's amount_out (gross)")
    minimum_output: str = Field(
        ..., description="expected_output adjusted for slippage; enforced on-chain"
    )
    target_contract: str
    call_data: str
    value: str
    deadline: int = Field(..., description="Absolute unix timestamp the tx must execute before")
    candidates: list[NormalizedQuote] = Field(default_factory=list)


# --------------------------------------------------------------------------- #
# Bridge (cross-chain) models. Distinct from swap because a bridge delivers    #
# output on a DIFFERENT chain — our AggregatorRouter's balance-delta minOut    #
# check can't apply. The slippage floor is always enforced by the bridge's own #
# calldata (`toAmountMin`). Settlement runs one of two ways:                   #
#   * router mode (when a router is configured for the source chain): the tx    #
#     goes through AggregatorRouter.executeBridge — on-chain target allowlist + #
#     an optional input-side fee — forwarding the bridge calldata;             #
#   * direct mode (fallback): the user's wallet calls the bridge contract       #
#     directly.                                                                 #
# See docs/BACKLOG.md.                                                          #
# --------------------------------------------------------------------------- #


class BridgeRequest(BaseModel):
    token_in: str = Field(..., description="Input token address on the source chain")
    token_out: str = Field(..., description="Output token address on the destination chain")
    amount_in: str = Field(..., description="Input amount, in token_in smallest units")
    from_chain_id: int = Field(..., description="Source EVM chain id")
    to_chain_id: int = Field(..., description="Destination EVM chain id")
    slippage_bps: int = Field(50, ge=0, le=10_000, description="Slippage tolerance in basis points")
    deadline_seconds: int = Field(1800, gt=0, description="UX hint only; bridges take minutes")
    taker: str | None = Field(None, description="Wallet that sends the source tx and receives on dest")


class BridgeQuote(BaseModel):
    """One bridge provider's cross-chain route, normalized for ranking + direct-wallet execution."""

    provider: str = Field(..., description="Quote source, e.g. 'lifi'")
    tool: str | None = Field(None, description="Underlying bridge used, e.g. 'across', 'stargate'")
    from_chain_id: int
    to_chain_id: int
    amount_out: str = Field(..., description="Gross output on the destination chain (smallest units)")
    min_amount_out: str = Field(
        ..., description="Guaranteed minimum output (provider-enforced on-chain); the ranking key"
    )
    from_amount_usd: float | None = None
    to_amount_usd: float | None = None
    gas_cost_usd: float | None = Field(None, description="Source-chain gas cost in USD (display)")
    fee_cost_usd: float | None = Field(None, description="Bridge/provider fees in USD (display)")
    estimated_duration_s: int | None = Field(None, description="Estimated time to delivery, seconds")
    # Execution payload. `target_contract`/`allowance_target`/`call_data`/`value` are the bridge
    # provider's own (e.g. the LI.FI diamond). In DIRECT mode the wallet signs this as-is. In ROUTER
    # mode the wallet instead calls `router_address`.executeBridge(...) passing these as the inner
    # target/allowanceTarget/callData/value, and approves the ROUTER (not the bridge) for token_in.
    target_contract: str
    call_data: str
    value: str = "0"
    allowance_target: str = Field(..., description="ERC-20 spender to approve for token_in")
    # Router mode: the source-chain AggregatorRouter the tx is settled through; None => direct mode.
    router_address: str | None = Field(
        None, description="Source-chain AggregatorRouter for router-mode execution; None for direct"
    )
    # Amount handed to the bridge (== the bridge calldata's fromAmount). Equals amount_in in direct
    # mode; in router mode it is amount_in minus the input-side protocol fee.
    bridge_amount: str = Field(..., description="Amount bridged (fromAmount in the bridge calldata)")
    # Input-side protocol fee retained by the router (amount_in - bridge_amount); "0" in direct mode.
    fee: str = Field("0", description="Protocol fee taken on the input token (smallest units)")


class BridgeResponse(BaseModel):
    winner: BridgeQuote
    expected_output: str = Field(..., description="Winner's amount_out (gross, on the dest chain)")
    minimum_output: str = Field(..., description="Winner's min_amount_out (guaranteed floor)")
    target_contract: str
    call_data: str
    value: str
    allowance_target: str
    router_address: str | None = Field(
        None, description="Source-chain AggregatorRouter for router-mode execution; None for direct"
    )
    bridge_amount: str = Field(..., description="Amount bridged (fromAmount in the bridge calldata)")
    fee: str = Field("0", description="Protocol fee taken on the input token (smallest units)")
    from_chain_id: int
    to_chain_id: int
    candidates: list[BridgeQuote] = Field(default_factory=list)
