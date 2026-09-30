import { describe, expect, it } from "vitest";
import { providerLabel } from "./providers";

describe("providerLabel", () => {
  it("maps known ids to brand labels", () => {
    expect(providerLabel("fynd")).toBe("AlphaForce");
    expect(providerLabel("okx")).toBe("OKX");
    expect(providerLabel("lifi")).toBe("LI.FI");
  });
  it("capitalizes an unknown id", () => {
    expect(providerLabel("kyber")).toBe("Kyber");
  });
  it("returns an empty string unchanged", () => {
    expect(providerLabel("")).toBe("");
  });
});
