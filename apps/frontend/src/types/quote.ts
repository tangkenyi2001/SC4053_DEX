// Mirror of the backend Pydantic models in apps/backend/app/models.py.
// Amounts are integer strings in the token's smallest unit — never parse them as JS numbers.

export interface QuoteRequest {
  token_in: string;
  token_out: string;
  amount_in: string;
  chain_id: number; // EVM chain the swap executes on (1 / 42161 / 8453 / 56)
  slippage_bps: number;
  deadline_seconds: number;
  taker?: string;
}

/**
 * A single hop in a Tycho/fynd route. Projected from Tycho's `Solution.swaps`
 * (see docs/tycho.md): component -> protocol/pool, token_in/out, split fraction.
 *
 * NOTE (frontend-proposed, not yet in the backend): the backend `NormalizedQuote`
 * does not expose route data today. This shape is what we need the fynd adapter to
 * add later. Only fynd/Tycho routes carry it; external providers (okx/1inch) return
 * opaque calldata and leave `route` undefined. Kept optional so nothing breaks
 * until the backend catches up. See docs/BACKLOG.md reconciliation list.
 */
export interface RouteHop {
  token_in: string;
  token_in_symbol?: string;
  token_out: string;
  token_out_symbol?: string;
  protocol: string; // e.g. "uniswap_v3", "curve"
  pool?: string; // pool / component address
  split: number; // fraction of the input routed through this hop, 0..1
}

export interface RouteInfo {
  hops: RouteHop[];
}

export interface NormalizedQuote {
  provider: string;
  amount_out: string;
  gas_estimate: number;
  gas_cost_in_token_out: string;
  net_output: string;
  // ETH->token_out price (token_out units per wei), used by the solver to normalize gas
  // across providers. Informational for the frontend; null when the adapter couldn't price it.
  token_out_per_wei?: number | null;
  target_contract: string;
  call_data: string;
  value: string;
  allowance_target: string;
  price_impact_bps: number | null;
  route?: RouteInfo; // present only for fynd/Tycho quotes
}

export interface QuoteResponse {
  winner: NormalizedQuote;
  expected_output: string;
  minimum_output: string;
  target_contract: string;
  call_data: string;
  value: string;
  deadline: number;
  candidates: NormalizedQuote[];
}

// Bridge (cross-chain) — mirrors the backend BridgeRequest/BridgeQuote/BridgeResponse in
// apps/backend/app/models.py. Settlement is either ROUTER mode (through AggregatorRouter.executeBridge,
// when `router_address` is present) or DIRECT mode (wallet -> bridge contract, `router_address` null).

export interface BridgeRequest {
  token_in: string;
  token_out: string;
  amount_in: string;
  from_chain_id: number;
  to_chain_id: number;
  slippage_bps: number;
  deadline_seconds: number;
  taker?: string;
}

export interface BridgeQuote {
  provider: string;
  tool?: string | null; // underlying bridge, e.g. "across"
  from_chain_id: number;
  to_chain_id: number;
  amount_out: string; // gross output on the destination chain
  min_amount_out: string; // guaranteed floor (provider-enforced)
  from_amount_usd?: number | null;
  to_amount_usd?: number | null;
  gas_cost_usd?: number | null;
  fee_cost_usd?: number | null;
  estimated_duration_s?: number | null;
  // Bridge provider's own target/spender/calldata (e.g. the LI.FI diamond). In router mode these are
  // passed as the inner target/allowanceTarget/callData/value to router.executeBridge.
  target_contract: string;
  call_data: string;
  value: string;
  allowance_target: string;
  router_address?: string | null; // source-chain AggregatorRouter for router mode; null => direct
  bridge_amount: string; // amount bridged (== bridge calldata fromAmount); == amount_in in direct mode
  fee: string; // input-side protocol fee (amount_in - bridge_amount); "0" in direct mode
}

export interface BridgeResponse {
  winner: BridgeQuote;
  expected_output: string;
  minimum_output: string;
  target_contract: string;
  call_data: string;
  value: string;
  allowance_target: string;
  router_address?: string | null;
  bridge_amount: string;
  fee: string;
  from_chain_id: number;
  to_chain_id: number;
  candidates: BridgeQuote[];
}
