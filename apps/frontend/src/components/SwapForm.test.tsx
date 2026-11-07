import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Mock } from "vitest";
import type { TokenInfo } from "@/lib/tokens";

vi.mock("@/components/TokenSelect", () => ({
  TokenSelect: ({ value }: { value: TokenInfo }) => <div data-testid="token-select">{value.symbol}</div>,
}));
// Max reserves native gas from the fee estimate; mock wagmi so no WagmiProvider is required.
vi.mock("wagmi", () => ({
  useEstimateFeesPerGas: vi.fn(() => ({ data: { maxFeePerGas: 0n, gasPrice: 0n } })),
}));
vi.mock("@/hooks/useTokenBalance", () => ({ useTokenBalance: vi.fn() }));

import { SwapForm } from "./SwapForm";
import { useTokenBalance } from "@/hooks/useTokenBalance";

const tokenIn: TokenInfo = { symbol: "WETH", name: "W", address: "0xWeth", decimals: 18, chainId: 1, color: "#0" };
const tokenOut: TokenInfo = { symbol: "USDC", name: "U", address: "0xUsdc", decimals: 6, chainId: 1, color: "#1" };

function setup(overrides: Partial<React.ComponentProps<typeof SwapForm>> = {}) {
  const props = {
    chainId: 1,
    tokenIn,
    tokenOut,
    amount: "",
    expectedOutput: undefined,
    isQuoting: false,
    slippageBps: 50,
    deadlineSeconds: 1800,
    onChainChange: vi.fn(),
    onAmountChange: vi.fn(),
    onTokenInChange: vi.fn(),
    onTokenOutChange: vi.fn(),
    onFlip: vi.fn(),
    onSlippageChange: vi.fn(),
    onDeadlineChange: vi.fn(),
    ...overrides,
  };
  render(<SwapForm {...props} />);
  return props;
}

afterEach(() => vi.clearAllMocks());

describe("SwapForm", () => {
  it("shows the estimated output when provided", () => {
    (useTokenBalance as Mock).mockReturnValue(undefined);
    setup({ expectedOutput: "1000000" }); // 1 USDC (6dp)
    expect(screen.getByText("1")).toBeInTheDocument();
  });

  it("shows 0.0 placeholder when there is no output", () => {
    (useTokenBalance as Mock).mockReturnValue(undefined);
    setup();
    expect(screen.getByText("0.0")).toBeInTheDocument();
  });

  it("accepts a valid numeric amount and rejects letters", async () => {
    (useTokenBalance as Mock).mockReturnValue(undefined);
    const props = setup();
    const input = screen.getByPlaceholderText("0.0");
    await userEvent.type(input, "1");
    expect(props.onAmountChange).toHaveBeenCalledWith("1");
    (props.onAmountChange as Mock).mockClear();
    await userEvent.type(input, "a");
    expect(props.onAmountChange).not.toHaveBeenCalled();
  });

  it("fills the balance when Max is clicked", async () => {
    (useTokenBalance as Mock).mockReturnValue({ value: 2000000000000000000n, decimals: 18, formatted: "2", symbol: "WETH" });
    const props = setup();
    await userEvent.click(screen.getByText("Max"));
    expect(props.onAmountChange).toHaveBeenCalledWith("2");
  });

  it("flips the direction", async () => {
    (useTokenBalance as Mock).mockReturnValue(undefined);
    const props = setup();
    await userEvent.click(screen.getByLabelText("Swap direction"));
    expect(props.onFlip).toHaveBeenCalled();
  });
});
