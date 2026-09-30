import { Info, Route as RouteIcon } from "lucide-react";
import type { QuoteResponse } from "@/types/quote";
import type { TokenInfo } from "@/lib/tokens";
import { providerLabel } from "@/lib/providers";
import { RouteGraph } from "@/components/RouteGraph";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog";

interface Props {
  quote: QuoteResponse;
  tokenIn: TokenInfo;
  tokenOut: TokenInfo;
}

/**
 * Full-width Tycho/fynd route section (Framing A): always shows fynd's on-chain
 * path, independent of which provider won on net output. Kept separate from the
 * "Best execution" card so winner data and fynd's route are never conflated.
 */
export function RoutePanel({ quote, tokenIn, tokenOut }: Props) {
  const fynd = quote.candidates.find((c) => c.provider === "fynd" && c.route);
  const winnerIsFynd = quote.winner.provider === "fynd";

  if (!fynd?.route) return null;

  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <RouteIcon className="size-4 text-muted-foreground" />
          <span className="text-base font-semibold">
            AlphaForce Route{" "}
            <span className="text-sm font-normal text-muted-foreground">
              ({winnerIsFynd ? "Winning Route" : "For Reference"})
            </span>
          </span>
        </div>
        <Dialog>
          <DialogTrigger className="text-xs font-medium text-primary hover:underline">
            Expand
          </DialogTrigger>
          <DialogContent className="max-w-3xl">
            <DialogHeader>
              <DialogTitle>AlphaForce Route (Tycho)</DialogTitle>
              <DialogDescription>
                On-chain path AlphaForce would take, split across pools. External providers
                (OKX / 0x / Binance / LI.FI) return opaque calldata and aren&apos;t graphed.
              </DialogDescription>
            </DialogHeader>
            <div className="overflow-x-auto rounded-xl border border-border bg-background p-6">
              <RouteGraph
                route={fynd.route}
                sourceAddr={tokenIn.address}
                targetAddr={tokenOut.address}
              />
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {!winnerIsFynd && (
        <p className="mb-3 flex items-start gap-1.5 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          This is AlphaForce&apos;s route, shown for transparency. Best execution is via{" "}
          <span className="font-semibold text-foreground">{providerLabel(quote.winner.provider)}</span>{" "}
          (see the card above).
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-background p-4">
        <RouteGraph
          route={fynd.route}
          sourceAddr={tokenIn.address}
          targetAddr={tokenOut.address}
        />
      </div>
    </div>
  );
}
