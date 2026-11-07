import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchTokenList } from "./tokenlist";
import { tokensForChain } from "./tokens";

// Derived from the curated source so adding a curated token cannot silently rot these tests.
const CURATED = tokensForChain(1).length;

afterEach(() => {
  vi.unstubAllGlobals();
});

const NEW_TOKEN = {
  address: "0x1111111111111111111111111111111111111111",
  symbol: "NEW",
  name: "New Token",
  decimals: 18,
  logoURI: "https://x/new.png",
};

describe("fetchTokenList", () => {
  it("merges curated defaults with the remote list, deduped and filtered", async () => {
    // Include a duplicate of a curated address (WETH) and an invalid-decimals token — both dropped.
    const body = {
      tokens: {
        1: [
          NEW_TOKEN,
          { address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", symbol: "WETH", decimals: 18 }, // dup
          { address: "0xbad", symbol: "BAD", decimals: 1.5 }, // non-integer decimals -> filtered
        ],
      },
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(body) }));

    const list = await fetchTokenList(1);
    expect(list.length).toBe(CURATED + 1); // only NEW_TOKEN added
    const added = list.find((t) => t.symbol === "NEW");
    expect(added).toMatchObject({ address: NEW_TOKEN.address, decimals: 18, chainId: 1 });
    expect(added?.color).toBeTruthy();
  });

  it("falls back to curated-only on a non-ok response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false }));
    const list = await fetchTokenList(1);
    expect(list.length).toBe(CURATED);
  });

  it("falls back to curated-only when fetch throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network")));
    const list = await fetchTokenList(1);
    expect(list.length).toBe(CURATED);
  });

  it("handles a missing tokens map", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }));
    const list = await fetchTokenList(1);
    expect(list.length).toBe(CURATED);
  });
});
