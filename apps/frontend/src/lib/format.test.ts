import { describe, expect, it } from "vitest";
import { formatAmount, formatBps } from "./format";

describe("formatAmount", () => {
  it("formats 18-decimal amounts", () => {
    expect(formatAmount("1000000000000000000", 18)).toBe("1");
  });

  it("truncates fractional digits", () => {
    expect(formatAmount("1234567890000000000", 18, 4)).toBe("1.2345");
  });

  it("handles 6-decimal tokens (USDC)", () => {
    expect(formatAmount("2500000", 6)).toBe("2.5");
  });

  it("returns the raw string on bad input", () => {
    expect(formatAmount("not-a-number", 18)).toBe("not-a-number");
  });
});

describe("formatBps", () => {
  it("renders basis points as a percentage", () => {
    expect(formatBps(50)).toBe("0.50%");
  });

  it("renders an em dash when unknown", () => {
    expect(formatBps(null)).toBe("—");
  });
});
