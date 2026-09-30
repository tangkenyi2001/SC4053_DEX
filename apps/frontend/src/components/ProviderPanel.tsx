import { Check, Info, Loader2, Trophy } from "lucide-react";
import type { QuoteResponse } from "@/types/quote";
import type { TokenInfo } from "@/lib/tokens";
import { formatAmount, formatBps } from "@/lib/format";
import { providerLabel, SWAP_PROVIDER_IDS } from "@/lib/providers";
import { TokenBadge } from "@/components/TokenBadge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface Props {
  quote: QuoteResponse;
  tokenOut: TokenInfo;
  isUpdating?: boolean; // background refetch in progress
  selectedProvider?: string; // undefined = use the best (winner)
  onSelect: (provider: string) => void;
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
  tokenOut,
  isUpdating,
  selectedProvider,
  onSelect,
}: Props) {
  const w = quote.winner;
  // The route the user will execute: their pick if it's still in the list, else the best.
  const chosen = quote.candidates.find((c) => c.provider === selectedProvider) ?? w;
  const isBest = chosen.provider === w.provider;
  const dec = tokenOut.decimals;
  const sym = tokenOut.symbol;
  // Sources the race returned nothing for — shown greyed at the bottom so the list is always the
  // full, fixed set (keeps the panel height stable). Ids missing from the returned candidates.
  const missingIds = SWAP_PROVIDER_IDS.filter(
    (id) => !quote.candidates.some((c) => c.provider === id),
  );

  return (
    <div className="flex h-full flex-col rounded-2xl border border-border bg-card p-5 shadow-sm">
      {/* Heading — same format/height as the swap card's "Swap" header. */}
      <div className="mb-4 flex min-h-8 items-center justify-between">
        <h2 className="text-base font-semibold">{isBest ? "Best Execution" : "Selected Route"}</h2>
        {isUpdating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {/* Chosen provider + its output — label vertically centered against the output block */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-sm font-semibold text-primary">
          <Trophy className="size-3.5" />
          {providerLabel(chosen.provider)}
        </span>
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

      {/* Stats — the metrics that explain the ranking (rate & min received live in the swap card). */}
      <dl className="mb-5 grid grid-cols-3 gap-x-4 gap-y-3 rounded-xl border border-border bg-background p-4">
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

      {/* Sources — every provider the backend races. Ones that returned a quote are selectable and
          ranked by net output; ones that didn't are greyed at the bottom so the list is always the
          full, fixed-height set. */}
      <div className="mt-auto">
        <div className="mb-2 text-xs font-medium text-muted-foreground">
          Sources ({SWAP_PROVIDER_IDS.length})
        </div>
        <ul className="space-y-2">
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
          {missingIds.map((id) => (
            <li key={`missing-${id}`}>
              <div className="flex w-full items-center justify-between rounded-lg border border-dashed border-border bg-transparent px-3 py-2 text-sm text-muted-foreground/70">
                <span className="flex items-center gap-2">
                  <span className="size-3.5" />
                  <span>{providerLabel(id)}</span>
                </span>
                <span className="text-xs italic">No route</span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
