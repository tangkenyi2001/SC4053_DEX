import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { RoutePanel } from "./RoutePanel";
import type { NormalizedQuote, QuoteResponse } from "@/types/quote";
import type { TokenInfo } from "@/lib/tokens";

vi.mock("@/hooks/useTokenList", () => ({ useTokenList: () => ({ data: [] }) }));

const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";

const tokenIn: TokenInfo = { symbol: "WETH", name: "W", address: WETH, decimals: 18, chainId: 1, color: "#0" };
const tokenOut: TokenInfo = { symbol: "USDC", name: "U", address: USDC, decimals: 6, chainId: 1, color: "#1" };

function quote(winnerProvider: string, withRoute: boolean): QuoteResponse {
  const fynd: NormalizedQuote = {
    provider: "fynd",
    amount_out: "1",
    gas_estimate: 1,
    gas_cost_in_token_out: "0",
    net_output: "1",
    target_contract: "0xt",
    call_data: "0x",
    value: "0",
    allowance_target: "0xt",
    price_impact_bps: null,
    route: withRoute
      ? { hops: [{ token_in: WETH, token_out: USDC, protocol: "uniswap_v3", pool: "0xp", split: 1 }] }
      : undefined,
  };
  const winner = winnerProvider === "fynd" ? fynd : { ...fynd, provider: winnerProvider, route: undefined };
  return {
    winner,
    expected_output: "1",
    minimum_output: "1",
    target_contract: "0xt",
    call_data: "0x",
    value: "0",
    deadline: 0,
    candidates: [fynd],
  };
}

describe("RoutePanel", () => {
  it("renders the fynd route as the winning route", () => {
    render(<RoutePanel quote={quote("fynd", true)} tokenIn={tokenIn} tokenOut={tokenOut} chainId={1} />);
    expect(screen.getByText(/AlphaForce Route/)).toBeInTheDocument();
    expect(screen.getByText(/Winning Route/)).toBeInTheDocument();
  });

  it("shows the for-reference banner when another provider won", () => {
    render(<RoutePanel quote={quote("okx", true)} tokenIn={tokenIn} tokenOut={tokenOut} chainId={1} />);
    expect(screen.getByText(/For Reference/)).toBeInTheDocument();
    expect(screen.getByText(/shown for transparency/)).toBeInTheDocument();
  });

  it("renders nothing when there is no fynd route", () => {
    const { container } = render(
      <RoutePanel quote={quote("okx", false)} tokenIn={tokenIn} tokenOut={tokenOut} chainId={1} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
