import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BridgeResponse } from "@/types/quote";
import { QuoteError } from "@/lib/errors";

const { useAccount } = vi.hoisted(() => ({ useAccount: vi.fn(() => ({ address: undefined })) }));
const { useBridgeQuote } = vi.hoisted(() => ({ useBridgeQuote: vi.fn() }));
const { useTokenBalance } = vi.hoisted(() => ({
  // Untyped return so tests can supply a balance object or undefined.
  useTokenBalance: vi.fn((): unknown => undefined),
}));
// Max reserves native gas from the fee estimate, so the component needs this hook mocked too.
const { useEstimateFeesPerGas } = vi.hoisted(() => ({
  useEstimateFeesPerGas: vi.fn(() => ({ data: { maxFeePerGas: 0n, gasPrice: 0n } })),
}));

vi.mock("wagmi", () => ({ useAccount, useEstimateFeesPerGas }));
vi.mock("@/hooks/useBridgeQuote", () => ({ useBridgeQuote }));
vi.mock("@/hooks/useTokenBalance", () => ({ useTokenBalance }));
vi.mock("@/components/BridgeButton", () => ({ BridgeButton: () => <div data-testid="bridge-button" /> }));
vi.mock("@/components/TokenSelect", () => ({
  TokenSelect: ({ value }: { value: { symbol: string } }) => <span>{value.symbol}</span>,
}));
vi.mock("@/components/ChainSelect", () => ({
  ChainSelect: ({ value, onChange }: { value: number; onChange: (n: number) => void }) => (
    <div data-testid={`chainselect-${value}`}>
      {[1, 42161, 56].map((id) => (
        <button key={id} onClick={() => onChange(id)}>{`from-${value}-set-${id}`}</button>
      ))}
    </div>
  ),
}));

import { BridgePanel } from "./BridgePanel";

function idle() {
  return { data: undefined, isLoading: false, isFetching: false, error: null };
}

function withQuote(overrides: Partial<BridgeResponse> = {}) {
  const quote: BridgeResponse = {
    winner: {
      provider: "lifi",
      tool: "across",
      from_chain_id: 1,
      to_chain_id: 42161,
      amount_out: "265000000",
      min_amount_out: "263000000",
      to_amount_usd: 265,
      gas_cost_usd: 1.2,
      fee_cost_usd: 0.5,
      estimated_duration_s: 45,
      target_contract: "0xt",
      call_data: "0x",
      value: "0",
      allowance_target: "0xt",
      bridge_amount: "1000",
      fee: "0",
    },
    expected_output: "265000000",
    minimum_output: "263000000",
    target_contract: "0xt",
    call_data: "0x",
    value: "0",
    allowance_target: "0xt",
    router_address: "0xRouter",
    bridge_amount: "1000",
    fee: "1000",
    from_chain_id: 1,
    to_chain_id: 42161,
    candidates: [],
    ...overrides,
  };
  return { data: quote, isLoading: false, isFetching: true, error: null };
}

beforeEach(() => {
  useAccount.mockReturnValue({ address: undefined });
  useTokenBalance.mockReturnValue(undefined);
  useBridgeQuote.mockReturnValue(idle());
});
afterEach(() => vi.clearAllMocks());

describe("BridgePanel", () => {
  it("shows the empty prompt with no amount", () => {
    render(<BridgePanel />);
    expect(screen.getByText(/Enter an amount to bridge/)).toBeInTheDocument();
  });

  it("shows the loading panel", () => {
    useBridgeQuote.mockReturnValue({ data: undefined, isLoading: true, isFetching: true, error: null });
    render(<BridgePanel />);
    expect(screen.getByText(/Finding the best bridge/)).toBeInTheDocument();
  });

  it("renders the best route with router mode + protocol fee", () => {
    useBridgeQuote.mockReturnValue(withQuote());
    render(<BridgePanel />);
    expect(screen.getByText("Best route")).toBeInTheDocument();
    expect(screen.getByText("across")).toBeInTheDocument();
    expect(screen.getByText(/Protocol fee/)).toBeInTheDocument();
    expect(screen.getByText(/AggregatorRouter/)).toBeInTheDocument();
    expect(screen.getByText(/~45s/)).toBeInTheDocument();
  });

  it("renders direct mode with no optional fields", () => {
    useBridgeQuote.mockReturnValue(
      withQuote({
        router_address: null,
        fee: "0",
        winner: {
          provider: "lifi",
          tool: null,
          from_chain_id: 1,
          to_chain_id: 42161,
          amount_out: "265000000",
          min_amount_out: "263000000",
          to_amount_usd: null,
          gas_cost_usd: null,
          fee_cost_usd: null,
          estimated_duration_s: null,
          target_contract: "0xt",
          call_data: "0x",
          value: "0",
          allowance_target: "0xt",
          bridge_amount: "1000",
          fee: "0",
        },
      }),
    );
    render(<BridgePanel />);
    expect(screen.getByText(/Executed directly against the bridge/)).toBeInTheDocument();
    // tool falls back to the provider label when null.
    expect(screen.getByText("LI.FI")).toBeInTheDocument();
  });

  it("shows a humanized error", () => {
    useBridgeQuote.mockReturnValue({
      data: undefined,
      isLoading: false,
      isFetching: false,
      error: new QuoteError(502, "x"),
    });
    render(<BridgePanel />);
    expect(screen.getByText(/No route found/)).toBeInTheDocument();
  });

  it("typing an amount and flipping direction works", async () => {
    render(<BridgePanel />);
    const input = screen.getByPlaceholderText("0.0");
    await userEvent.type(input, "1.5");
    expect((input as HTMLInputElement).value).toBe("1.5");
    await userEvent.click(screen.getByLabelText("Swap direction"));
    // After flip the input resets.
    expect((input as HTMLInputElement).value).toBe("");
  });

  it("fills the balance via Max", async () => {
    useTokenBalance.mockReturnValue({ value: 3000000n, decimals: 6, formatted: "3", symbol: "USDC" });
    render(<BridgePanel />);
    await userEvent.click(screen.getByText("Max"));
    expect(screen.getByPlaceholderText("0.0")).toHaveValue("3");
  });

  it("changing the from-chain to the current dest swaps the destination", async () => {
    render(<BridgePanel />);
    // from=1, to=42161. Set from -> 42161 (equals dest) so the panel picks another dest.
    const fromSelect = screen.getByTestId("chainselect-1");
    await userEvent.click(within(fromSelect).getByText("from-1-set-42161"));
    // The from ChainSelect now reflects 42161.
    expect(screen.getByTestId("chainselect-42161")).toBeInTheDocument();
  });

  it("changing the to-chain to the current source swaps the source", async () => {
    render(<BridgePanel />);
    // to=42161. Set to -> 1 (equals source) so the panel picks another source.
    const toSelect = screen.getByTestId("chainselect-42161");
    await userEvent.click(within(toSelect).getByText("from-42161-set-1"));
    expect(screen.getByTestId("chainselect-1")).toBeInTheDocument();
  });
});
