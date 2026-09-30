import { describe, expect, it } from "vitest";
import { QuoteError, humanizeQuoteError, humanizeSwapError } from "./errors";

describe("humanizeQuoteError", () => {
  it("maps 502 to a no-route message", () => {
    expect(humanizeQuoteError(new QuoteError(502, "x"))).toMatch(/No route found/);
  });
  it("passes through the 503 message verbatim", () => {
    expect(humanizeQuoteError(new QuoteError(503, "rate limited"))).toBe("rate limited");
  });
  it("maps 400 to an invalid-request message", () => {
    expect(humanizeQuoteError(new QuoteError(400, "x"))).toMatch(/Invalid swap request/);
  });
  it("maps other 5xx to an unavailable message", () => {
    expect(humanizeQuoteError(new QuoteError(500, "x"))).toMatch(/unavailable/);
  });
  it("returns the QuoteError message for other statuses", () => {
    expect(humanizeQuoteError(new QuoteError(418, "teapot"))).toBe("teapot");
  });
  it("maps a fetch TypeError to a backend-unreachable message", () => {
    expect(humanizeQuoteError(new TypeError("Failed to fetch"))).toMatch(/Can't reach/);
  });
  it("returns a generic Error's message", () => {
    expect(humanizeQuoteError(new Error("boom"))).toBe("boom");
  });
  it("returns a default string for non-Error values", () => {
    expect(humanizeQuoteError("nope")).toMatch(/Failed to fetch a quote/);
  });
});

describe("humanizeSwapError", () => {
  it.each([
    ["User rejected the request", /rejected in wallet/],
    ["user denied transaction", /rejected in wallet/],
    ["Error 4001", /rejected in wallet/],
    ["insufficient funds for gas", /Insufficient funds/],
    ["DeadlineExpired()", /Quote expired/],
    ["InsufficientOutput(1, 2)", /slippage/],
    ["TargetNotApproved(0x..)", /allowlisted/],
    ["Router not configured for this chain", /Router not configured/],
  ])("maps %s", (input, expected) => {
    expect(humanizeSwapError(new Error(input))).toMatch(expected);
  });

  it("falls back to the first line, truncated", () => {
    const msg = "something odd\nsecond line";
    expect(humanizeSwapError(new Error(msg))).toBe("something odd");
  });

  it("handles non-Error values", () => {
    expect(humanizeSwapError("plain string")).toBe("plain string");
  });
});
