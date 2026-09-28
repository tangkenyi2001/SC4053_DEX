// Mirror of the backend Pydantic models in apps/backend/app/models.py.
// Amounts are integer strings in the token's smallest unit — never parse them as JS numbers.

export interface QuoteRequest {
  token_in: string;
  token_out: string;
  amount_in: string;
  slippage_bps: number;
  deadline_seconds: number;
  taker?: string;
}

export interface NormalizedQuote {
  provider: string;
  amount_out: string;
  gas_estimate: number;
  gas_cost_in_token_out: string;
  net_output: string;
  target_contract: string;
  call_data: string;
  value: string;
  allowance_target: string;
  price_impact_bps: number | null;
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
