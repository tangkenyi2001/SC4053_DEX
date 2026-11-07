import { describe, expect, it } from "vitest";
import {
  colorFor,
  defaultBridgeToken,
  defaultPair,
  logoFor,
  symbolFor,
  tokenByAddress,
  tokenBySymbol,
  tokensForChain,
} from "./tokens";

const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";

describe("tokensForChain", () => {
  it("returns the curated list for a known chain", () => {
    expect(tokensForChain(1).length).toBeGreaterThan(0);
  });
  it("returns [] for an unknown chain", () => {
    expect(tokensForChain(999999)).toEqual([]);
  });
});

describe("defaultPair", () => {
  it("returns the native asset paired with USDC", () => {
    const [a, b] = defaultPair(1);
    expect(a.symbol).toBe("ETH");
    expect(b.symbol).toBe("USDC");
  });
});

describe("tokenBySymbol", () => {
  it("finds a token by symbol", () => {
    expect(tokenBySymbol(1, "DAI")?.symbol).toBe("DAI");
  });
  it("returns undefined when absent", () => {
    expect(tokenBySymbol(1, "NOPE")).toBeUndefined();
  });
});

describe("defaultBridgeToken", () => {
  it("prefers USDC", () => {
    expect(defaultBridgeToken(1).symbol).toBe("USDC");
  });
});

describe("tokenByAddress", () => {
  it("finds by address case-insensitively", () => {
    expect(tokenByAddress(WETH.toLowerCase())?.symbol).toBe("WETH");
  });
  it("returns undefined for a missing address or none", () => {
    expect(tokenByAddress("0xdead")).toBeUndefined();
    expect(tokenByAddress()).toBeUndefined();
  });
});

describe("symbolFor", () => {
  it("returns the registry symbol", () => {
    expect(symbolFor(USDC)).toBe("USDC");
  });
  it("uses the fallback when unknown", () => {
    expect(symbolFor("0xabc", "FOO")).toBe("FOO");
  });
  it("returns ? when no address and no fallback", () => {
    expect(symbolFor()).toBe("?");
  });
  it("truncates an unknown address", () => {
    expect(symbolFor("0x1234567890abcdef")).toBe("0x12…ef");
  });
});

describe("logoFor", () => {
  it("returns a logo for a known token", () => {
    expect(logoFor(WETH)).toBeTruthy();
  });
  it("returns undefined for an unknown token", () => {
    expect(logoFor("0xabc")).toBeUndefined();
  });
});

describe("colorFor", () => {
  it("returns the registry color for a known token", () => {
    expect(colorFor(USDC)).toBe("#2775ca");
  });
  it("derives a deterministic hashed hue for an unknown address", () => {
    const c = colorFor("0xdeadbeef");
    expect(c).toMatch(/^hsl\(/);
    expect(colorFor("0xdeadbeef")).toBe(c); // deterministic
  });
  it("handles no address", () => {
    expect(colorFor()).toMatch(/^hsl\(/);
  });
});
