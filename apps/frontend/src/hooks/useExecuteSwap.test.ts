import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Mock } from "vitest";
import type { NormalizedQuote, QuoteRequest } from "@/types/quote";

const { writeContractAsync } = vi.hoisted(() => ({
  writeContractAsync: vi.fn().mockResolvedValue("0xhash"),
}));

vi.mock("wagmi", () => ({
  useWriteContract: () => ({ writeContractAsync, isPending: false }),
}));

vi.mock("@/lib/chains", async (orig) => {
  const actual = await orig<typeof import("@/lib/chains")>();
  return { ...actual, routerAddressFor: vi.fn() };
});

import { useExecuteSwap } from "./useExecuteSwap";
import { routerAddressFor } from "@/lib/chains";

const ROUTER = "0x2222222222222222222222222222222222222222";

const REQ: QuoteRequest = {
  token_in: "0x3333333333333333333333333333333333333333",
  token_out: "0x4444444444444444444444444444444444444444",
  amount_in: "1000",
  chain_id: 1,
  slippage_bps: 50,
  deadline_seconds: 600,
};

const CHOSEN = {
  provider: "fynd",
  target_contract: "0x5555555555555555555555555555555555555555",
  allowance_target: "0x5555555555555555555555555555555555555555",
  call_data: "0xcalldata",
  value: "0",
} as unknown as NormalizedQuote;

beforeEach(() => (routerAddressFor as unknown as Mock).mockReset());
afterEach(() => vi.clearAllMocks());

describe("useExecuteSwap", () => {
  it("calls executeSwap with the chosen route args", async () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(ROUTER);
    const { result } = renderHook(() => useExecuteSwap());
    await result.current.execute(REQ, CHOSEN, 980n, 12345);
    expect(writeContractAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        address: ROUTER,
        chainId: 1,
        functionName: "executeSwap",
      }),
    );
    const arg = writeContractAsync.mock.calls[0][0].args[0];
    expect(arg.minOut).toBe(980n);
    expect(arg.amountIn).toBe(1000n);
    expect(arg.deadline).toBe(12345n);
  });

  it("throws when no router is configured for the chain", async () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(undefined);
    const { result } = renderHook(() => useExecuteSwap());
    await expect(result.current.execute(REQ, CHOSEN, 980n, 1)).rejects.toThrow(
      /Router not configured/,
    );
    expect(writeContractAsync).not.toHaveBeenCalled();
  });
});
