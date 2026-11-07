import { describe, expect, it } from "vitest";
import { layoutRoute, protocolLabel } from "./route-layout";
import type { RouteHop } from "@/types/quote";

const WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2";
const USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const DAI = "0x6B175474E89094C44Da98b954EedeAC495271d0F";
const USDT = "0xdAC17F958D2ee523a2206206994597C13D831ec7";
const ETH_SENTINEL = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";
const NULL_ADDRESS = "0x0000000000000000000000000000000000000000";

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
    // The two hops fed directly by the shared source (h0: WETH->USDC, h1: WETH->DAI) sit in
    // different rows; h1 and its own downstream hop (h2: DAI->USDC) share the same row.
    expect(byId(nodes, "h0").y).not.toBe(byId(nodes, "h1").y);
    expect(byId(nodes, "h2").y).toBe(byId(nodes, "h1").y);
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

  it("connects a native-ETH route even though fynd's hops use address(0), not the project's sentinel", () => {
    // sourceAddr is the project's EIP-7528 native sentinel (what the frontend passes for an ETH
    // swap), but fynd's route data starts with plain address(0) for its native_wrapper hop (see
    // providers/fynd.py) — these must be treated as the same token or the graph walk finds no path.
    const hops: RouteHop[] = [
      { token_in: NULL_ADDRESS, token_out: WETH, protocol: "native_wrapper", split: 0 },
      { token_in: WETH, token_out: USDC, protocol: "uniswap_v3", split: 0 },
    ];
    const { nodes, edges } = layoutRoute(hops, ETH_SENTINEL, USDC);
    expect(nodes).toHaveLength(4); // source, 2 hop nodes, target
    expect(edges).toHaveLength(3);
    expect(edges.every((e) => e.d.startsWith("M "))).toBe(true);
  });

  it("shows each pool's OWN split instead of duplicating a shared upstream hop's split", () => {
    // Three pools all fed by the SAME native_wrapper step (a genuine Tycho shape: one wrap feeding
    // several downstream pools). A previous "enumerate every source->target path as an independent
    // lane" implementation duplicated the wrap hop into every lane and labeled all three with the
    // WRAP step's split instead of each pool's own — this locks in that each node/edge is built
    // 1:1 from hops, so the wrap renders once and each pool keeps its own split.
    const wrap: RouteHop = { token_in: NULL_ADDRESS, token_out: WETH, protocol: "native_wrapper", split: 1 };
    const hops: RouteHop[] = [
      wrap,
      { token_in: WETH, token_out: USDC, protocol: "uniswap_v3", split: 0.5 },
      { token_in: WETH, token_out: USDC, protocol: "uniswap_v4", split: 0.3 },
      { token_in: WETH, token_out: USDC, protocol: "pancakeswap_v3", split: 0.2 },
    ];
    const { nodes, edges } = layoutRoute(hops, ETH_SENTINEL, USDC);

    const wrapNodes = nodes.filter((n) => n.caption === "Native Wrapper");
    expect(wrapNodes).toHaveLength(1); // rendered once, not once per downstream pool

    const shown = edges.filter((e) => e.showSplit).map((e) => e.split).sort();
    expect(shown).toEqual([0.2, 0.3, 0.5]); // each pool's own split, not the wrap's split x3

    // Every node is referenced by at least one edge — no floating/orphaned nodes are possible by
    // construction (each hop always gets exactly one incoming edge).
    const referenced = new Set(edges.flatMap((e) => [e.from, e.to]));
    expect(nodes.every((n) => referenced.has(n.id))).toBe(true);
  });

  it("stays linear instead of exploding combinatorially on a route with DAG reconvergence", () => {
    // A -> B via two pools, B -> C via two pools: 4 hops, but the OLD path-enumeration model would
    // have enumerated 2x2=4 full paths and then duplicated the shared A->B legs across them. With
    // nodes/edges built 1:1 from hops, node/edge count must stay proportional to hop count.
    const A = WETH, B = DAI, C = USDC;
    const hops: RouteHop[] = [
      { token_in: A, token_out: B, protocol: "uniswap_v3", split: 0.6 },
      { token_in: A, token_out: B, protocol: "uniswap_v4", split: 0.4 },
      { token_in: B, token_out: C, protocol: "curve", split: 0.5 },
      { token_in: B, token_out: C, protocol: "balancer_v2", split: 0.5 },
    ];
    const { nodes, edges } = layoutRoute(hops, A, C);
    const hopNodeCount = nodes.filter((n) => n.kind === "hop").length;
    expect(hopNodeCount).toBe(hops.length); // exactly one node per hop, never duplicated
    expect(edges.length).toBeLessThanOrEqual(hops.length * 2); // each hop: 1 edge (+1 merge if final)
  });
});
