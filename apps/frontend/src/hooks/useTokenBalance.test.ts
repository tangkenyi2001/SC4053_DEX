import { afterEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { Mock } from "vitest";

const { useAccount, useBalance } = vi.hoisted(() => ({
  useAccount: vi.fn(),
  useBalance: vi.fn(),
}));

vi.mock("wagmi", () => ({ useAccount, useBalance }));

import { useTokenBalance } from "./useTokenBalance";

afterEach(() => vi.clearAllMocks());

describe("useTokenBalance", () => {
  it("returns the balance data when connected", () => {
    (useAccount as Mock).mockReturnValue({ address: "0xabc" });
    (useBalance as Mock).mockReturnValue({ data: { value: 5n, decimals: 18, formatted: "5", symbol: "WETH" } });
    const { result } = renderHook(() => useTokenBalance("0xtoken", 1));
    expect(result.current?.value).toBe(5n);
  });

  it("passes enabled=false to useBalance when disconnected", () => {
    (useAccount as Mock).mockReturnValue({ address: undefined });
    (useBalance as Mock).mockReturnValue({ data: undefined });
    const { result } = renderHook(() => useTokenBalance("0xtoken"));
    expect(result.current).toBeUndefined();
    expect((useBalance as Mock).mock.calls[0][0].query.enabled).toBe(false);
  });
});
