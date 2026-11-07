import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Mock } from "vitest";
import type { BridgeRequest, BridgeResponse } from "@/types/quote";

const { writeContractAsync, sendTransactionAsync } = vi.hoisted(() => ({
  writeContractAsync: vi.fn().mockResolvedValue("0xhash"),
  sendTransactionAsync: vi.fn().mockResolvedValue("0xhash"),
}));

vi.mock("wagmi", () => ({
  useWriteContract: () => ({ writeContractAsync, isPending: false }),
  useSendTransaction: () => ({ sendTransactionAsync, isPending: false }),
}));

vi.mock("@/lib/chains", async (orig) => {
  const actual = await orig<typeof import("@/lib/chains")>();
  return { ...actual, routerAddressFor: vi.fn() };
});

import { resolveRouter, useExecuteBridge } from "./useExecuteBridge";
import { routerAddressFor } from "@/lib/chains";

const LIFI_DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";
const ROUTER = "0x2222222222222222222222222222222222222222";

const REQ: BridgeRequest = {
  token_in: "0x3333333333333333333333333333333333333333",
  token_out: "0x4444444444444444444444444444444444444444",
  amount_in: "1000",
  from_chain_id: 8453,
  to_chain_id: 42161,
  slippage_bps: 50,
  deadline_seconds: 1800,
};

function quote(overrides: Partial<BridgeResponse> = {}): BridgeResponse {
  return {
    winner: {} as never,
    expected_output: "990",
    minimum_output: "980",
    target_contract: LIFI_DIAMOND,
    call_data: "0xcalldata",
    value: "0",
    allowance_target: LIFI_DIAMOND,
    router_address: null,
    bridge_amount: "1000",
    fee: "0",
    from_chain_id: 8453,
    to_chain_id: 42161,
    candidates: [],
    ...overrides,
  };
}

beforeEach(() => {
  (routerAddressFor as unknown as Mock).mockReset();
  writeContractAsync.mockClear();
  sendTransactionAsync.mockClear();
});
afterEach(() => vi.clearAllMocks());

describe("resolveRouter", () => {
  it("direct mode when the quote has no router_address", () => {
    expect(resolveRouter(REQ, quote())).toEqual({ router: null, mismatch: false });
  });

  it("router mode when the quoted router matches the known deployment", () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(ROUTER);
    expect(resolveRouter(REQ, quote({ router_address: ROUTER }))).toEqual({
      router: ROUTER,
      mismatch: false,
    });
  });

  it("mismatch when the quoted router is unrecognized", () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(undefined);
    expect(resolveRouter(REQ, quote({ router_address: ROUTER }))).toEqual({
      router: null,
      mismatch: true,
    });
  });
});

describe("useExecuteBridge", () => {
  it("spenderFor returns the router in router mode and the bridge in direct mode", () => {
    const { result } = renderHook(() => useExecuteBridge());
    (routerAddressFor as unknown as Mock).mockReturnValue(ROUTER);
    expect(result.current.spenderFor(REQ, quote({ router_address: ROUTER }))).toBe(ROUTER);
    (routerAddressFor as unknown as Mock).mockReturnValue(undefined);
    expect(result.current.spenderFor(REQ, quote())).toBe(LIFI_DIAMOND);
  });

  it("spenderFor returns undefined on a router mismatch", () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(undefined);
    const { result } = renderHook(() => useExecuteBridge());
    expect(result.current.spenderFor(REQ, quote({ router_address: ROUTER }))).toBeUndefined();
  });

  it("approve calls writeContractAsync with the erc20 approve args", async () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(undefined);
    const { result } = renderHook(() => useExecuteBridge());
    await result.current.approve(REQ, quote());
    expect(writeContractAsync).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: "approve", args: [LIFI_DIAMOND, 1000n] }),
    );
  });

  it("approve throws when the route is unrecognized", async () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(undefined);
    const { result } = renderHook(() => useExecuteBridge());
    await expect(result.current.approve(REQ, quote({ router_address: ROUTER }))).rejects.toThrow(
      /refusing to approve/,
    );
  });

  it("bridge in router mode calls executeBridge on the router", async () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(ROUTER);
    const { result } = renderHook(() => useExecuteBridge());
    await result.current.bridge(REQ, quote({ router_address: ROUTER }));
    expect(writeContractAsync).toHaveBeenCalledWith(
      expect.objectContaining({ address: ROUTER, functionName: "executeBridge" }),
    );
  });

  it("bridge in router mode forwards the full native amount as value for native input", async () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(ROUTER);
    const { result } = renderHook(() => useExecuteBridge());
    const nativeReq = { ...REQ, token_in: "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" };
    await result.current.bridge(nativeReq, quote({ router_address: ROUTER }));
    expect(writeContractAsync).toHaveBeenCalledWith(expect.objectContaining({ value: 1000n }));
  });

  it("bridge in direct mode signs the provider tx", async () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(undefined);
    const { result } = renderHook(() => useExecuteBridge());
    await result.current.bridge(REQ, quote());
    expect(sendTransactionAsync).toHaveBeenCalledWith(
      expect.objectContaining({ to: LIFI_DIAMOND, data: "0xcalldata" }),
    );
  });

  it("bridge refuses an untrusted target", async () => {
    const { result } = renderHook(() => useExecuteBridge());
    await expect(
      result.current.bridge(REQ, quote({ target_contract: "0xdead" })),
    ).rejects.toThrow(/Unrecognized bridge contract/);
  });

  it("bridge refuses a router mismatch", async () => {
    (routerAddressFor as unknown as Mock).mockReturnValue(undefined);
    const { result } = renderHook(() => useExecuteBridge());
    await expect(
      result.current.bridge(REQ, quote({ router_address: ROUTER })),
    ).rejects.toThrow(/doesn't match/);
  });
});
