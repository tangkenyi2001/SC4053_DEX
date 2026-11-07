import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const { fetchQuote, fetchBridge } = vi.hoisted(() => ({
  fetchQuote: vi.fn(),
  fetchBridge: vi.fn(),
}));
const { fetchTokenList } = vi.hoisted(() => ({ fetchTokenList: vi.fn() }));

vi.mock("@/lib/api", () => ({ fetchQuote, fetchBridge }));
vi.mock("@/lib/tokenlist", () => ({ fetchTokenList }));

import { useQuote } from "./useQuote";
import { useBridgeQuote } from "./useBridgeQuote";
import { useTokenList } from "./useTokenList";
import type { BridgeRequest, QuoteRequest } from "@/types/quote";

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}

afterEach(() => vi.clearAllMocks());

const QREQ: QuoteRequest = {
  token_in: "0xIn",
  token_out: "0xOut",
  amount_in: "1000",
  chain_id: 1,
  slippage_bps: 50,
  deadline_seconds: 600,
};

describe("useQuote", () => {
  it("is disabled and does not fetch when req is null", () => {
    renderHook(() => useQuote(null), { wrapper: wrapper() });
    expect(fetchQuote).not.toHaveBeenCalled();
  });

  it("fetches and returns data when the request is complete", async () => {
    fetchQuote.mockResolvedValue({ winner: { provider: "fynd" } });
    const { result } = renderHook(() => useQuote(QREQ), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.winner.provider).toBe("fynd");
  });
});

describe("useBridgeQuote", () => {
  const BREQ: BridgeRequest = {
    token_in: "0xIn",
    token_out: "0xOut",
    amount_in: "1000",
    from_chain_id: 8453,
    to_chain_id: 42161,
    slippage_bps: 50,
    deadline_seconds: 1800,
  };

  it("is disabled when the route is same-chain", () => {
    renderHook(() => useBridgeQuote({ ...BREQ, to_chain_id: 8453 }), { wrapper: wrapper() });
    expect(fetchBridge).not.toHaveBeenCalled();
  });

  it("fetches for a cross-chain request", async () => {
    fetchBridge.mockResolvedValue({ winner: { provider: "lifi" } });
    const { result } = renderHook(() => useBridgeQuote(BREQ), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data?.winner.provider).toBe("lifi");
  });
});

describe("useTokenList", () => {
  it("fetches the token list for a chain", async () => {
    fetchTokenList.mockResolvedValue([{ symbol: "WETH" }]);
    const { result } = renderHook(() => useTokenList(1), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(fetchTokenList).toHaveBeenCalledWith(1);
  });
});
