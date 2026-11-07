import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chainById,
  chainName,
  explorerTxUrl,
  isTrustedBridgeTarget,
  lifiScanUrl,
  LIFI_DIAMOND,
} from "./chains";

describe("chainById", () => {
  it("returns a known chain", () => {
    expect(chainById(1)?.name).toBe("Ethereum");
  });
  it("returns undefined for an unknown chain", () => {
    expect(chainById(999)).toBeUndefined();
  });
});

describe("chainName", () => {
  it("names a known chain", () => {
    expect(chainName(42161)).toBe("Arbitrum");
  });
  it("falls back to Chain <id> for an unknown chain", () => {
    expect(chainName(999)).toBe("Chain 999");
  });
});

describe("explorerTxUrl", () => {
  it("builds a per-chain explorer URL", () => {
    expect(explorerTxUrl(42161, "0xabc")).toBe("https://arbiscan.io/tx/0xabc");
  });
  it("defaults to Etherscan for an unknown chain", () => {
    expect(explorerTxUrl(999, "0xabc")).toBe("https://etherscan.io/tx/0xabc");
  });
});

describe("isTrustedBridgeTarget", () => {
  it("accepts the LI.FI diamond (any case)", () => {
    expect(isTrustedBridgeTarget(LIFI_DIAMOND.toLowerCase())).toBe(true);
  });
  it("rejects other addresses and undefined", () => {
    expect(isTrustedBridgeTarget("0xdead")).toBe(false);
    expect(isTrustedBridgeTarget(undefined)).toBe(false);
  });
});

describe("lifiScanUrl", () => {
  it("builds the LI.FI scan URL", () => {
    expect(lifiScanUrl("0xabc")).toBe("https://scan.li.fi/tx/0xabc");
  });
});

describe("routerAddressFor", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("returns undefined when no router is configured", async () => {
    // Must stub + re-import: RAW_ROUTERS reads import.meta.env at module load, so without this the
    // assertion depends on whether the developer happens to have VITE_ROUTER_1 set in their .env.
    vi.stubEnv("VITE_ROUTER_1", "");
    vi.resetModules();
    const { routerAddressFor: fresh } = await import("./chains");
    expect(fresh(1)).toBeUndefined();
  });

  it("returns a configured, valid router address", async () => {
    vi.stubEnv("VITE_ROUTER_1", LIFI_DIAMOND);
    vi.resetModules();
    const { routerAddressFor: fresh } = await import("./chains");
    expect(fresh(1)).toBe(LIFI_DIAMOND);
  });

  it("returns undefined for an invalid configured address", async () => {
    vi.stubEnv("VITE_ROUTER_1", "not-an-address");
    vi.resetModules();
    const { routerAddressFor: fresh } = await import("./chains");
    expect(fresh(1)).toBeUndefined();
  });
});
