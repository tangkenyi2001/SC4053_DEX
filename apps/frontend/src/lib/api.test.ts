import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchBridge, fetchQuote } from "./api";
import { QuoteError } from "./errors";
import type { BridgeRequest, QuoteRequest } from "@/types/quote";

const QUOTE_REQ: QuoteRequest = {
  token_in: "0xIn",
  token_out: "0xOut",
  amount_in: "1000",
  chain_id: 1,
  slippage_bps: 50,
  deadline_seconds: 600,
};

const BRIDGE_REQ: BridgeRequest = {
  token_in: "0xIn",
  token_out: "0xOut",
  amount_in: "1000",
  from_chain_id: 8453,
  to_chain_id: 42161,
  slippage_bps: 50,
  deadline_seconds: 1800,
};

function mockFetch(res: Partial<Response> & { json?: () => Promise<unknown> }) {
  const fn = vi.fn().mockResolvedValue(res as Response);
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("fetchQuote", () => {
  it("posts to /quote and returns the parsed body", async () => {
    const body = { winner: { provider: "fynd" } };
    const fn = mockFetch({ ok: true, json: () => Promise.resolve(body) });
    const out = await fetchQuote(QUOTE_REQ);
    expect(out).toEqual(body);
    expect(fn).toHaveBeenCalledWith(
      "http://localhost:8000/quote",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("throws QuoteError with a string detail on !ok", async () => {
    mockFetch({ ok: false, status: 502, statusText: "Bad Gateway", json: () => Promise.resolve({ detail: "no route" }) });
    await expect(fetchQuote(QUOTE_REQ)).rejects.toMatchObject({
      status: 502,
      message: "no route",
    });
  });

  it("stringifies a non-string detail", async () => {
    mockFetch({ ok: false, status: 400, statusText: "Bad Request", json: () => Promise.resolve({ detail: [{ loc: "x" }] }) });
    const err = await fetchQuote(QUOTE_REQ).catch((e) => e as QuoteError);
    expect(err).toBeInstanceOf(QuoteError);
    expect((err as QuoteError).message).toContain("loc");
  });

  it("falls back to statusText when the error body is not JSON", async () => {
    mockFetch({ ok: false, status: 500, statusText: "Server Error", json: () => Promise.reject(new Error("not json")) });
    await expect(fetchQuote(QUOTE_REQ)).rejects.toMatchObject({
      status: 500,
      message: "Server Error",
    });
  });
});

describe("fetchBridge", () => {
  it("posts to /bridge and returns the parsed body", async () => {
    const body = { winner: { provider: "lifi" } };
    const fn = mockFetch({ ok: true, json: () => Promise.resolve(body) });
    const out = await fetchBridge(BRIDGE_REQ);
    expect(out).toEqual(body);
    expect(fn).toHaveBeenCalledWith(
      "http://localhost:8000/bridge",
      expect.objectContaining({ method: "POST" }),
    );
  });
});
