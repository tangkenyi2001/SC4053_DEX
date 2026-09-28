import type { RouteHop } from "@/types/quote";
import { colorFor, symbolFor } from "@/lib/tokens";

/**
 * Lane-based layout for a Tycho/fynd route graph, modeled on an aggregator's
 * route view.
 *
 * A split route is a set of parallel paths from the source token to the target.
 * Each path gets its own vertical *lane*. Within a lane, every hop's OUTPUT token
 * becomes its own node, captioned underneath with the pool/protocol that produced
 * it (the node itself already shows the token). Lanes fan out from a shared source
 * node and merge into a shared target node. Connectors are orthogonal (right
 * angles); the split % is rendered inline, breaking the fan-out line.
 *
 * Pure (no React/DOM) so it can be unit-tested.
 */

export type NodeKind = "source" | "target" | "hop";

export interface LayoutNode {
  id: string; // unique per position (tokens may repeat across lanes)
  tokenAddr: string;
  symbol: string;
  color: string;
  caption: string; // pool/protocol under the node ("" for source/target)
  poolTitle: string; // full pool address for hover, if any
  kind: NodeKind;
  col: number;
  x: number;
  y: number;
}

export interface LayoutEdge {
  id: string;
  from: string; // node id
  to: string; // node id
  split: number; // 0..1
  showSplit: boolean; // inline % shown on the fan-out hop only
  d: string; // SVG path (orthogonal)
  labelX: number; // inline-% anchor (on the line)
  labelY: number;
}

export interface RouteLayout {
  nodes: LayoutNode[];
  edges: LayoutEdge[];
  width: number;
  height: number;
}

const NODE_R = 22;
const COL_W = 152;
const LANE_H = 108;
const PAD_X = NODE_R + 16;
const CAP_TOP = 16; // room above the top lane
const CAP_BOTTOM = 44; // room below the bottom lane for symbol + pool captions
const ELBOW_GAP = 24; // horizontal run before an edge turns toward its lane

/** Pretty protocol name, e.g. "uniswap_v3" -> "Uniswap V3". */
export function protocolLabel(p: string): string {
  return p
    .split("_")
    .map((s) => (/^v\d+$/i.test(s) ? s.toUpperCase() : s.charAt(0).toUpperCase() + s.slice(1)))
    .join(" ");
}

/** Build a polyline SVG path, dropping zero-length (duplicate) segments. */
function orthPath(points: [number, number][]): string {
  const kept: [number, number][] = [];
  for (const p of points) {
    const last = kept[kept.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) kept.push(p);
  }
  return kept.map(([x, y], i) => `${i === 0 ? "M" : "L"} ${x} ${y}`).join(" ");
}

/** Enumerate simple source→target paths by walking hops (routes flow forward). */
function enumeratePaths(hops: RouteHop[], src: string, tgt: string): RouteHop[][] {
  const bySource = new Map<string, RouteHop[]>();
  for (const h of hops) {
    const k = h.token_in.toLowerCase();
    if (!bySource.has(k)) bySource.set(k, []);
    bySource.get(k)!.push(h);
  }
  const paths: RouteHop[][] = [];
  const walk = (token: string, acc: RouteHop[], seen: Set<string>) => {
    if (token === tgt && acc.length > 0) {
      paths.push([...acc]);
      return;
    }
    for (const h of bySource.get(token) ?? []) {
      const v = h.token_out.toLowerCase();
      if (seen.has(v)) continue; // guard against cycles
      walk(v, [...acc, h], new Set(seen).add(v));
    }
  };
  walk(src, [], new Set([src]));
  return paths;
}

export function layoutRoute(
  hops: RouteHop[],
  sourceAddr: string,
  targetAddr: string,
): RouteLayout {
  const src = sourceAddr.toLowerCase();
  const tgt = targetAddr.toLowerCase();

  const paths = enumeratePaths(hops, src, tgt);
  const laneCount = Math.max(paths.length, 1);
  const maxLen = Math.max(...paths.map((p) => p.length), 1);
  const targetCol = maxLen + 1;

  const colX = (c: number) => PAD_X + c * COL_W;
  const laneY = (l: number) => CAP_TOP + NODE_R + l * LANE_H;
  const centerY = CAP_TOP + NODE_R + ((laneCount - 1) * LANE_H) / 2;

  const nodes: LayoutNode[] = [];
  const edges: LayoutEdge[] = [];

  const sourceNode: LayoutNode = {
    id: "s",
    tokenAddr: src,
    symbol: symbolFor(sourceAddr),
    color: colorFor(sourceAddr),
    caption: "",
    poolTitle: "",
    kind: "source",
    col: 0,
    x: colX(0),
    y: centerY,
  };
  const targetNode: LayoutNode = {
    id: "t",
    tokenAddr: tgt,
    symbol: symbolFor(targetAddr),
    color: colorFor(targetAddr),
    caption: "",
    poolTitle: "",
    kind: "target",
    col: targetCol,
    x: colX(targetCol),
    y: centerY,
  };
  nodes.push(sourceNode, targetNode);

  // Orthogonal connector between two node centers, riding a lane's channel.
  const connect = (
    a: LayoutNode,
    b: LayoutNode,
    ly: number,
  ): { d: string; runX1: number; runX2: number } => {
    const x1 = a.x + NODE_R;
    const y1 = a.y;
    const x2 = b.x - NODE_R;
    const y2 = b.y;
    const gap = Math.min(ELBOW_GAP, Math.max((x2 - x1) / 2, 2));
    const cx1 = x1 + gap;
    const cx2 = x2 - gap;
    const d = orthPath([
      [x1, y1],
      [cx1, y1],
      [cx1, ly],
      [cx2, ly],
      [cx2, y2],
      [x2, y2],
    ]);
    return { d, runX1: cx1, runX2: cx2 };
  };

  paths.forEach((path, lane) => {
    const ly = laneY(lane);
    let prev = sourceNode;
    path.forEach((h, i) => {
      const outAddr = h.token_out;
      const node: LayoutNode = {
        id: `l${lane}h${i}`,
        tokenAddr: outAddr,
        symbol: symbolFor(outAddr, h.token_out_symbol),
        color: colorFor(outAddr),
        caption: protocolLabel(h.protocol),
        poolTitle: h.pool ?? "",
        kind: "hop",
        col: i + 1,
        x: colX(i + 1),
        y: ly,
      };
      nodes.push(node);

      const seg = connect(prev, node, ly);
      const isFanOut = i === 0;
      edges.push({
        id: `e-${lane}-${i}`,
        from: prev.id,
        to: node.id,
        split: h.split,
        // Show the % only for a genuine parallel split (>1 lane) with a meaningful
        // fraction. A single route reports split 0/1 (full amount) — no % to show.
        showSplit: isFanOut && laneCount > 1 && h.split > 0 && h.split < 0.999,
        d: seg.d,
        labelX: (seg.runX1 + seg.runX2) / 2,
        labelY: ly,
      });
      prev = node;
    });

    // Merge the lane's last node into the shared target.
    const merge = connect(prev, targetNode, ly);
    edges.push({
      id: `m-${lane}`,
      from: prev.id,
      to: targetNode.id,
      split: 1,
      showSplit: false,
      d: merge.d,
      labelX: (merge.runX1 + merge.runX2) / 2,
      labelY: ly,
    });
  });

  const width = colX(targetCol) + NODE_R + PAD_X;
  const height = laneY(laneCount - 1) + NODE_R + CAP_BOTTOM;
  return { nodes, edges, width, height };
}

export const ROUTE_LAYOUT_CONSTANTS = { NODE_R, COL_W, LANE_H, PAD_X };
