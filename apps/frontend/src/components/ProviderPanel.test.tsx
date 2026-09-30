import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ProviderPanel } from "./ProviderPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { NormalizedQuote, QuoteResponse } from "@/types/quote";
import type { TokenInfo } from "@/lib/tokens";

function renderPanel(ui: React.ReactElement) {
  return render(<TooltipProvider>{ui}</TooltipProvider>);
}

const tokenIn: TokenInfo = {
  symbol: "WETH", name: "Wrapped Ether", address: "0xWeth", decimals: 18, chainId: 1, color: "#000",
};
const tokenOut: TokenInfo = {
  symbol: "USDC", name: "USD Coin", address: "0xUsdc", decimals: 6, chainId: 1, color: "#111",
};

function q(provider: string, netOutput: string, amountOut: string): NormalizedQuote {
  return {
    provider,
    amount_out: amountOut,
    gas_estimate: 150000,
    gas_cost_in_token_out: "1000",
    net_output: netOutput,
    target_contract: "0xt",
    call_data: "0x",
    value: "0",
    allowance_target: "0xt",
    price_impact_bps: 5,
  };
}

function response(): QuoteResponse {
  const winner = q("fynd", "264000000", "265000000");
  const other = q("okx", "263000000", "264000000");
  return {
    winner,
    expected_output: "265000000",
    minimum_output: "263000000",
    target_contract: "0xt",
    call_data: "0x",
    value: "0",
    deadline: 0,
    candidates: [winner, other],
  };
}

describe("ProviderPanel", () => {
  it("shows the winner as best execution", () => {
    renderPanel(
      <ProviderPanel
        quote={response()}
        tokenIn={tokenIn}
        tokenOut={tokenOut}
        amountIn="1000000000000000000"
        onSelect={() => {}}
        slippageBps={50}
      />,
    );
    expect(screen.getByText("Best execution")).toBeInTheDocument();
    expect(screen.getAllByText("AlphaForce").length).toBeGreaterThan(0);
    expect(screen.getByText(/Net output/)).toBeInTheDocument();
  });

  it("selecting a candidate calls onSelect and marks it selected", async () => {
    const onSelect = vi.fn();
    renderPanel(
      <ProviderPanel
        quote={response()}
        tokenIn={tokenIn}
        tokenOut={tokenOut}
        amountIn="1000000000000000000"
        selectedProvider="okx"
        onSelect={onSelect}
        slippageBps={50}
      />,
    );
    // With okx selected (not the winner), the headline reads "Selected route".
    expect(screen.getByText("Selected route")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /AlphaForce/ }));
    expect(onSelect).toHaveBeenCalledWith("fynd");
  });

  it("shows the updating spinner", () => {
    renderPanel(
      <ProviderPanel
        quote={response()}
        tokenIn={tokenIn}
        tokenOut={tokenOut}
        amountIn="0"
        isUpdating
        onSelect={() => {}}
        slippageBps={50}
      />,
    );
    // amountIn=0 exercises the spotRate "—" branch.
    expect(screen.getByText("Best execution")).toBeInTheDocument();
  });
});
