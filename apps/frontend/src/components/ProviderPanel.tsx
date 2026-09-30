import { formatUnits } from "viem";
import { Check, Info, Loader2, Trophy } from "lucide-react";
import type { QuoteResponse } from "@/types/quote";
import type { TokenInfo } from "@/lib/tokens";
import { formatAmount, formatBps } from "@/lib/format";
import { providerLabel } from "@/lib/providers";
import { TokenBadge } from "@/components/TokenBadge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface Props {
  quote: QuoteResponse;
  tokenIn: TokenInfo;
  tokenOut: TokenInfo;
  amountIn: string; // integer string, smallest units
  isUpdating?: boolean; // background refetch in progress
  selectedProvider?: string; // undefined = use the best (winner)
  onSelect: (provider: string) => void;
  slippageBps: number;
}

/** Display-only spot rate (never used for on-chain amounts). */
function spotRate(amountIn: string, out: string, decIn: number, decOut: number): string {
  const a = Number(formatUnits(BigInt(amountIn || "0"), decIn));
  const o = Number(formatUnits(BigInt(out || "0"), decOut));
  if (!a || !o) return "—";
  const r = o / a;
  return r >= 1 ? r.toLocaleString(undefined, { maximumFractionDigits: 4 }) : r.toPrecision(4);
}

/** minOut = amount_out * (1 - slippage), integer math (mirrors the backend). */
function applySlippage(amountOut: string, bps: number): string {
  return ((BigInt(amountOut || "0") * BigInt(10_000 - bps)) / 10_000n).toString();
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
        {label}
        {hint && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-help">
                <Info className="size-3" />
              </span>
            </TooltipTrigger>
            <TooltipContent>{hint}</TooltipContent>
          </Tooltip>
        )}
      </dt>
      <dd className="tabular mt-0.5 text-sm font-medium">{value}</dd>
    </div>
  );
}

/** The chosen execution: provider, output, stats, and the ranked, selectable candidate list. */
export function ProviderPanel({
  quote,
  tokenIn,
  tokenOut,
  amountIn,
  isUpdating,
  selectedProvider,
  onSelect,
  slippageBps,
}: Props) {
  const w = quote.winner;
  // The route the user will execute: their pick if it's still in the list, else the best.
  const chosen = quote.candidates.find((c) => c.provider === selectedProvider) ?? w;
  const isBest = chosen.provider === w.provider;
  const dec = tokenOut.decimals;
  const sym = tokenOut.symbol;

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      {/* Chosen execution headline */}
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Trophy className="size-3.5 text-primary" />
            {isBest ? "Best execution" : "Selected route"}
            {isUpdating && <Loader2 className="size-3 animate-spin" />}
          </div>
          <div className="mt-1">
            <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-sm font-semibold text-primary">
              {providerLabel(chosen.provider)}
            </span>
          </div>
        </div>
        <div className="text-right">
          <div className="tabular text-2xl font-bold leading-tight">
            {formatAmount(chosen.amount_out, dec)}
          </div>
          <div className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
            <TokenBadge address={tokenOut.address} symbol={sym} logoURI={tokenOut.logoURI} size={14} />
            {sym}
          </div>
        </div>
      </div>

      {/* Rate */}
      <div className="mb-4 text-xs text-muted-foreground">
        1 {tokenIn.symbol} ≈{" "}
        <span className="tabular text-foreground">
          {spotRate(amountIn, chosen.amount_out, tokenIn.decimals, dec)}
        </span>{" "}
        {sym}
      </div>

      {/* Stats */}
      <dl className="mb-5 grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-border bg-background p-4">
        <Stat
          label="Min received"
          value={`${formatAmount(applySlippage(chosen.amount_out, slippageBps), dec)} ${sym}`}
          hint="Enforced on-chain by the router. The swap reverts below this."
        />
        <Stat label="Price impact" value={formatBps(chosen.price_impact_bps)} />
        <Stat
          label="Network cost"
          value={`≈ ${formatAmount(chosen.gas_cost_in_token_out, dec)} ${sym}`}
          hint={`Gas converted into ${sym} and subtracted to rank by net output (${chosen.gas_estimate.toLocaleString()} gas).`}
        />
        <Stat
          label="Net output"
          value={`${formatAmount(chosen.net_output, dec)} ${sym}`}
          hint="amount out − network cost. This is the ranking key."
        />
      </dl>

      {/* Candidates — click to choose a route */}
      {quote.candidates.length > 1 && (
        <div>
          <div className="mb-2 text-xs font-medium text-muted-foreground">
            Choose a route ({quote.candidates.length})
          </div>
          <ul className="space-y-1">
            {quote.candidates.map((c, i) => {
              const isWinner = c.provider === w.provider;
              const isSelected = c.provider === chosen.provider;
              return (
                <li key={`${c.provider}-${i}`}>
                  <button
                    type="button"
                    onClick={() => onSelect(c.provider)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition-colors",
                      isSelected
                        ? "bg-primary/10 ring-1 ring-primary/40"
                        : "bg-background hover:bg-accent",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      {isSelected ? (
                        <Check className="size-3.5 text-primary" />
                      ) : (
                        <span className="size-3.5" />
                      )}
                      <span className={cn(isSelected && "font-semibold")}>
                        {providerLabel(c.provider)}
                      </span>
                      {isWinner && (
                        <span className="rounded bg-primary/20 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                          BEST
                        </span>
                      )}
                    </span>
                    <span className="tabular flex items-center gap-1.5 text-muted-foreground">
                      {formatAmount(c.net_output, dec)}
                      <TokenBadge address={tokenOut.address} symbol={sym} logoURI={tokenOut.logoURI} size={15} />
                      {sym}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
