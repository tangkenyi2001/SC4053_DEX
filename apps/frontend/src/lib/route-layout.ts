import type { RouteHop } from "@/types/quote";
import { colorFor, symbolFor } from "@/lib/tokens";

/**
 * DAG layout for a Tycho/fynd route graph, modeled on an aggregator's route view.
 *
 * Nodes and edges are built ONE-TO-ONE with the hops array — never by enumerating source→target
 * paths. Tycho's split routes routinely reconverge (several pools fed by the same upstream hop,
 * e.g. one native_wrapper feeding many downstream pools) and real routes can carry 20+ hops; a
 * previous "enumerate every simple path as an independent lane" implementation exploded
 * combinatorially on that shape (one 27-hop live route produced 153 nodes / 200 edges, with shown
 * split labels summing to >20 instead of 1.0) and could also mislabel every sibling lane with its
 * shared upstream hop's split instead of its own. Building nodes/edges directly from hops makes
 * both bugs structurally impossible: every hop gets exactly one node and one incoming edge.
 *
 * Column = topological depth from source (longest-path layering). Row = stable top-to-bottom
 * stacking within a column, in input order. A hop's split % is only shown on the edge where its
 * token actually diverges (i.e. its predecessor feeds more than one downstream hop) — never on an
 * edge from the shared source unless the source itself is genuinely the divergence point.
 *
 * Pure (no React/DOM) so it can be unit-tested.
 */

export type NodeKind = "source" | "target" | "hop";

export interface LayoutNode {
  id: string;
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
  showSplit: boolean; // inline % shown only where this edge's token genuinely diverges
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
const ROW_H = 108;
const PAD_X = NODE_R + 16;
const CAP_TOP = 16; // room above the top row
const CAP_BOTTOM = 44; // room below the bottom row for symbol + pool captions
const ELBOW_GAP = 24; // horizontal run before an edge turns toward its row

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

// EIP-7528 native-asset sentinel (the project's convention, passed in as sourceAddr/targetAddr for
// a native ETH/BNB swap) vs. plain address(0) (what fynd's route data actually uses for its
// native_wrapper hop — see providers/fynd.py). Both mean "native asset"; normalize so hops that use
// address(0) still resolve against the sentinel the frontend passes in.
const NATIVE_SENTINEL = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";
const NULL_ADDRESS = "0x0000000000000000000000000000000000000000";
const normalizeForMatch = (addr: string): string => {
  const lower = addr.toLowerCase();
  return lower === NULL_ADDRESS ? NATIVE_SENTINEL : lower;
};

export function layoutRoute(
  hops: RouteHop[],
  sourceAddr: string,
  targetAddr: string,
): RouteLayout {
  const src = normalizeForMatch(sourceAddr);
  const tgt = normalizeForMatch(targetAddr);

  const colX = (c: number) => PAD_X + c * COL_W;

  const sourceNode: LayoutNode = {
    id: "s",
    tokenAddr: sourceAddr,
    symbol: symbolFor(sourceAddr),
    color: colorFor(sourceAddr),
    caption: "",
    poolTitle: "",
    kind: "source",
    col: 0,
    x: colX(0),
    y: 0, // y assigned once row count is known
  };
  const targetNode: LayoutNode = {
    id: "t",
    tokenAddr: targetAddr,
    symbol: symbolFor(targetAddr),
    color: colorFor(targetAddr),
    caption: "",
    poolTitle: "",
    kind: "target",
    col: 0, // col assigned once depth is known
    x: 0,
    y: 0,
  };

  // One node per hop (its OUTPUT token, captioned by the protocol that produced it).
  const hopNodes: LayoutNode[] = hops.map((h, i) => ({
    id: `h${i}`,
    tokenAddr: h.token_out,
    symbol: symbolFor(h.token_out, h.token_out_symbol),
    color: colorFor(h.token_out),
    caption: protocolLabel(h.protocol),
    poolTitle: h.pool ?? "",
    kind: "hop" as const,
    col: -1,
    x: 0,
    y: 0,
  }));
  const hopOf = new Map<string, RouteHop>(hopNodes.map((hn, i) => [hn.id, hops[i]]));

  // Each intermediate token's producer — the one hop whose output is that token. Resolves a hop's
  // predecessor node (the shared source, or whichever earlier hop produced its input token).
  const producerByToken = new Map<string, LayoutNode>();
  hopNodes.forEach((hn, i) => producerByToken.set(normalizeForMatch(hops[i].token_out), hn));

  const predecessorOf = (h: RouteHop): LayoutNode => {
    const key = normalizeForMatch(h.token_in);
    if (key === src) return sourceNode;
    // Fall back to the source for a token_in that never matches any producer or the source itself
    // (shouldn't happen for well-formed data) — still renders connected rather than vanishing.
    return producerByToken.get(key) ?? sourceNode;
  };

  // Column = topological depth from source (1 + predecessor's column). Resolved iteratively since
  // hops aren't guaranteed to be listed in dependency order.
  const colOf = new Map<string, number>([["s", 0]]);
  for (let guard = 0; guard <= hops.length; guard++) {
    let progress = false;
    hopNodes.forEach((hn) => {
      if (colOf.has(hn.id)) return;
      const pred = predecessorOf(hopOf.get(hn.id)!);
      const predCol = colOf.get(pred.id);
      if (predCol !== undefined) {
        colOf.set(hn.id, predCol + 1);
        progress = true;
      }
    });
    if (!progress) break;
  }
  // Any hop whose predecessor chain never resolved (e.g. a genuine cycle in malformed data) still
  // gets a column so it renders instead of silently disappearing.
  hopNodes.forEach((hn) => {
    if (!colOf.has(hn.id)) colOf.set(hn.id, 1);
  });

  const maxCol = Math.max(0, ...hopNodes.map((hn) => colOf.get(hn.id)!));
  const targetCol = maxCol + 1;

  // Row: inherit the predecessor's row when free, so a hop continues its upstream hop's row in a
  // visually straight line instead of zig-zagging; otherwise take the next free row in its column.
  // Processed in column order so a predecessor's row is always assigned before its dependents.
  const rowTakenInCol = new Map<number, Set<number>>();
  const rowOf = new Map<string, number>();
  const byCol = [...hopNodes].sort((a, b) => colOf.get(a.id)! - colOf.get(b.id)!);
  let maxRow = 0;
  byCol.forEach((hn) => {
    const h = hopOf.get(hn.id)!;
    const c = colOf.get(hn.id)!;
    const pred = predecessorOf(h);
    const preferredRow = pred.id === "s" ? undefined : rowOf.get(pred.id);
    const taken = rowTakenInCol.get(c) ?? new Set<number>();
    let row = preferredRow !== undefined && !taken.has(preferredRow) ? preferredRow : 0;
    while (taken.has(row)) row++;
    taken.add(row);
    rowTakenInCol.set(c, taken);
    rowOf.set(hn.id, row);
    maxRow = Math.max(maxRow, row);
  });
  const rowCount = maxRow + 1;

  const rowY = (r: number) => CAP_TOP + NODE_R + r * ROW_H;
  const centerY = CAP_TOP + NODE_R + ((rowCount - 1) * ROW_H) / 2;

  sourceNode.y = centerY;
  targetNode.col = targetCol;
  targetNode.x = colX(targetCol);
  targetNode.y = centerY;
  hopNodes.forEach((hn) => {
    hn.col = colOf.get(hn.id)!;
    hn.x = colX(hn.col);
    hn.y = rowY(rowOf.get(hn.id)!);
  });

  // Orthogonal connector between two node centers, riding a row's channel.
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

  // A hop's split % is only meaningful at the point its upstream token genuinely diverges — i.e.
  // its predecessor feeds more than one downstream hop. Counting here (rather than assuming "the
  // first hop of a lane") is what makes each pool show its OWN split instead of a shared upstream
  // hop's split getting duplicated across every sibling.
  const outDegree = new Map<string, number>();
  hops.forEach((h) => {
    const predId = predecessorOf(h).id;
    outDegree.set(predId, (outDegree.get(predId) ?? 0) + 1);
  });

  const edges: LayoutEdge[] = [];
  hopNodes.forEach((hn, i) => {
    const h = hops[i];
    const pred = predecessorOf(h);
    const ly = hn.y;
    const seg = connect(pred, hn, ly);
    const diverges = (outDegree.get(pred.id) ?? 0) > 1;
    edges.push({
      id: `e${i}`,
      from: pred.id,
      to: hn.id,
      split: h.split,
      showSplit: diverges && h.split > 0 && h.split < 0.999,
      d: seg.d,
      labelX: (seg.runX1 + seg.runX2) / 2,
      labelY: ly,
    });
    if (normalizeForMatch(h.token_out) === tgt) {
      const merge = connect(hn, targetNode, ly);
      edges.push({
        id: `m${i}`,
        from: hn.id,
        to: targetNode.id,
        split: 1,
        showSplit: false,
        d: merge.d,
        labelX: (merge.runX1 + merge.runX2) / 2,
        labelY: ly,
      });
    }
  });

  const width = colX(targetCol) + NODE_R + PAD_X;
  const height = rowY(rowCount - 1) + NODE_R + CAP_BOTTOM;
  return { nodes: [sourceNode, targetNode, ...hopNodes], edges, width, height };
}

export const ROUTE_LAYOUT_CONSTANTS = { NODE_R, COL_W, LANE_H: ROW_H, PAD_X };
