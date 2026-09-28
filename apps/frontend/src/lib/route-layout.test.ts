import { describe, expect, it } from "vitest";
import { layoutRoute, protocolLabel } from "./route-layout";
import type { RouteHop } from "@/types/quote";

const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const DAI = "0x6B175474E89094C44Da98b954EedeAC495271d0F";
const USDT = "0xdAC17F958D2ee523a2206206994597C13D831ec7";

const byId = <T extends { id: string }>(nodes: T[], id: string): T =>
  nodes.find((n) => n.id === id)!;

describe("layoutRoute", () => {
  it("fans out from a shared source and merges into a shared target", () => {
    const hops: RouteHop[] = [
      { token_in: WETH, token_out: USDC, protocol: "uniswap_v3", split: 0.7 },
      { token_in: WETH, token_out: DAI, protocol: "uniswap_v2", split: 0.3 },
      { token_in: DAI, token_out: USDC, protocol: "curve", split: 0.3 },
    ];
    const { nodes, edges } = layoutRoute(hops, WETH, USDC);

    const source = byId(nodes, "s");
    const target = byId(nodes, "t");
    expect(source.kind).toBe("source");
    expect(target.kind).toBe("target");
    expect(source.col).toBe(0);
    expect(target.col).toBeGreaterThan(source.col);

    // 5 nodes: source, target, 1 (lane A) + 2 (lane B); 5 edges (2 + 3).
    expect(nodes).toHaveLength(5);
    expect(edges).toHaveLength(5);
  });

  it("captions hop nodes with the pool/protocol that produced them", () => {
    const hops: RouteHop[] = [
      { token_in: WETH, token_out: DAI, protocol: "uniswap_v2", split: 1 },
      { token_in: DAI, token_out: USDC, protocol: "curve", split: 1 },
    ];
    const { nodes } = layoutRoute(hops, WETH, USDC);
    const captions = nodes.filter((n) => n.kind === "hop").map((n) => n.caption);
    expect(captions).toContain("Uniswap V2");
    expect(captions).toContain("Curve");
    // Source/target carry no pool caption.
    expect(byId(nodes, "s").caption).toBe("");
    expect(byId(nodes, "t").caption).toBe("");
  });

  it("separates a direct hop and a multi-hop detour onto different lanes", () => {
    const hops: RouteHop[] = [
      { token_in: WETH, token_out: USDC, protocol: "uniswap_v3", split: 0.7 },
      { token_in: WETH, token_out: DAI, protocol: "uniswap_v2", split: 0.3 },
      { token_in: DAI, token_out: USDC, protocol: "curve", split: 0.3 },
    ];
    const { nodes } = layoutRoute(hops, WETH, USDC);
    // First node of each lane sits at a different y.
    expect(byId(nodes, "l0h0").y).not.toBe(byId(nodes, "l1h0").y);
  });

  it("gives parallel direct pools their own lanes with inline split %", () => {
    const hops: RouteHop[] = [
      { token_in: WETH, token_out: USDC, protocol: "uniswap_v3", split: 0.6 },
      { token_in: WETH, token_out: USDC, protocol: "sushiswap", split: 0.4 },
    ];
    const { nodes, edges } = layoutRoute(hops, WETH, USDC);
    expect(nodes).toHaveLength(4); // source, target, 2 pool nodes
    expect(edges).toHaveLength(4);
    const fanOuts = edges.filter((e) => e.showSplit);
    expect(fanOuts).toHaveLength(2);
    expect(fanOuts[0].labelY).not.toBe(fanOuts[1].labelY);
  });

  it("handles a simple single-hop route", () => {
    const hops: RouteHop[] = [
      { token_in: WETH, token_out: USDT, protocol: "uniswap_v2", split: 1 },
    ];
    const { nodes, edges, width, height } = layoutRoute(hops, WETH, USDT);
    expect(nodes).toHaveLength(3); // source, target, one hop node
    expect(edges).toHaveLength(2);
    expect(edges[0].d.startsWith("M ")).toBe(true);
    expect(edges[0].showSplit).toBe(false); // 100% → no inline %
    expect(width).toBeGreaterThan(0);
    expect(height).toBeGreaterThan(0);
  });

  it("prettifies protocol ids", () => {
    expect(protocolLabel("uniswap_v3")).toBe("Uniswap V3");
    expect(protocolLabel("balancer_v2")).toBe("Balancer V2");
    expect(protocolLabel("curve")).toBe("Curve");
  });
});
