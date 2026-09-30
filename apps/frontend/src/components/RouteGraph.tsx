import { useMemo, useState } from "react";
import type { RouteInfo } from "@/types/quote";
import { layoutRoute, ROUTE_LAYOUT_CONSTANTS } from "@/lib/route-layout";
import { logoFor } from "@/lib/tokens";

const { NODE_R } = ROUTE_LAYOUT_CONSTANTS;

interface Props {
  route: RouteInfo;
  sourceAddr: string;
  targetAddr: string;
  /** Resolve a token address to a logo (e.g. from the wide LI.FI list); falls back to the curated
   *  registry. Lets route nodes show real icons for non-curated tokens, like the token picker. */
  resolveLogo?: (address?: string) => string | undefined;
  className?: string;
}

function splitLabel(split: number): string {
  const pct = split * 100;
  return `${pct.toFixed(pct % 1 === 0 ? 0 : 2)}%`;
}

/**
 * Renders a Tycho/fynd route as a layered graph: token nodes (logo when known,
 * colored monogram otherwise) with the pool that produced them captioned beneath,
 * connected by orthogonal lines with the split % inline in the fan-out line.
 * Hand-rolled SVG — matches an aggregator's route view with no graph dependency.
 */
export function RouteGraph({ route, sourceAddr, targetAddr, resolveLogo, className }: Props) {
  const layout = useMemo(
    () => layoutRoute(route.hops, sourceAddr, targetAddr),
    [route, sourceAddr, targetAddr],
  );
  const [failedLogos, setFailedLogos] = useState<Set<string>>(new Set());

  if (!route.hops.length) return null;

  return (
    <svg
      role="img"
      aria-label="Token routing path"
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      width={layout.width}
      height={layout.height}
      className={className}
      // Intrinsic px size keeps node size CONSTANT across routes; shrinks (never
      // grows) to fit narrow screens, and the container scrolls if wider.
      style={{ maxWidth: "100%", height: "auto", display: "block", margin: "0 auto" }}
    >
      {/* circular clips for logos */}
      <defs>
        {layout.nodes.map((n) => (
          <clipPath key={n.id} id={`clip-${n.id}`}>
            <circle cx={n.x} cy={n.y} r={NODE_R} />
          </clipPath>
        ))}
      </defs>

      {/* edges */}
      {layout.edges.map((e) => {
        const label = splitLabel(e.split);
        const w = label.length * 7.5 + 10;
        return (
          <g key={e.id}>
            <path
              d={e.d}
              fill="none"
              stroke="hsl(var(--border))"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {e.showSplit && (
              <g>
                {/* break the line: paint the panel bg behind the % text */}
                <rect
                  x={e.labelX - w / 2}
                  y={e.labelY - 9}
                  width={w}
                  height={18}
                  rx={4}
                  fill="hsl(var(--background))"
                />
                <text
                  x={e.labelX}
                  y={e.labelY + 4}
                  textAnchor="middle"
                  className="fill-foreground"
                  style={{ fontSize: 12.5, fontWeight: 600, fontVariantNumeric: "tabular-nums" }}
                >
                  {label}
                </text>
              </g>
            )}
          </g>
        );
      })}

      {/* nodes */}
      {layout.nodes.map((n) => {
        const logo = resolveLogo?.(n.tokenAddr) ?? logoFor(n.tokenAddr);
        const showLogo = logo && !failedLogos.has(n.id);
        return (
          <g key={n.id}>
            {n.poolTitle && <title>{n.poolTitle}</title>}
            <circle
              cx={n.x}
              cy={n.y}
              r={NODE_R}
              fill={n.color}
              stroke="hsl(var(--background))"
              strokeWidth={2}
            />
            {showLogo ? (
              <image
                href={logo}
                x={n.x - NODE_R}
                y={n.y - NODE_R}
                width={NODE_R * 2}
                height={NODE_R * 2}
                clipPath={`url(#clip-${n.id})`}
                preserveAspectRatio="xMidYMid slice"
                onError={() =>
                  setFailedLogos((prev) => {
                    const next = new Set(prev);
                    next.add(n.id);
                    return next;
                  })
                }
              />
            ) : (
              <text
                x={n.x}
                y={n.y + 1}
                textAnchor="middle"
                dominantBaseline="middle"
                fill="#fff"
                style={{ fontSize: NODE_R * 0.5, fontWeight: 700 }}
              >
                {n.symbol.slice(0, 4)}
              </text>
            )}
            {/* token symbol always labeled beneath (node itself may be a logo) */}
            <text
              x={n.x}
              y={n.y + NODE_R + 15}
              textAnchor="middle"
              className="fill-foreground"
              style={{ fontSize: 11, fontWeight: 500 }}
            >
              {n.symbol}
            </text>
            {/* pool/protocol caption for hop nodes, under the symbol */}
            {n.caption && (
              <text
                x={n.x}
                y={n.y + NODE_R + 29}
                textAnchor="middle"
                className="fill-muted-foreground"
                style={{ fontSize: 10 }}
              >
                {n.caption}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
