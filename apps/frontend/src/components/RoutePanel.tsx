import { useMemo } from "react";
import { Info, Route as RouteIcon } from "lucide-react";
import type { QuoteResponse } from "@/types/quote";
import type { TokenInfo } from "@/lib/tokens";
import { providerLabel } from "@/lib/providers";
import { useTokenList } from "@/hooks/useTokenList";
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
  chainId: number;
}

/**
 * Full-width Tycho/fynd route section (Framing A): always shows fynd's on-chain
 * path, independent of which provider won on net output. Kept separate from the
 * "Best execution" card so winner data and fynd's route are never conflated.
 */
export function RoutePanel({ quote, tokenIn, tokenOut, chainId }: Props) {
  const fynd = quote.candidates.find((c) => c.provider === "fynd" && c.route);
  const winnerIsFynd = quote.winner.provider === "fynd";

  // Resolve route-node logos from the wide token list (+ the active pair), like the token picker,
  // so intermediate/non-curated tokens show real icons instead of monograms.
  const { data: tokens } = useTokenList(chainId);
  const resolveLogo = useMemo(() => {
    const map = new Map<string, string | undefined>();
    for (const t of tokens ?? []) map.set(t.address.toLowerCase(), t.logoURI);
    map.set(tokenIn.address.toLowerCase(), tokenIn.logoURI);
    map.set(tokenOut.address.toLowerCase(), tokenOut.logoURI);
    return (address?: string) => (address ? map.get(address.toLowerCase()) : undefined);
  }, [tokens, tokenIn, tokenOut]);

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
                resolveLogo={resolveLogo}
              />
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {!winnerIsFynd && (
        <p className="mb-3 flex items-start gap-1.5 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          <Info className="mt-0.5 size-3.5 shrink-0" />
          This is AlphaForce&apos;s route, shown for transparency. Best execution is via{" "}
          <span className="font-semibold text-foreground">{providerLabel(quote.winner.provider)}</span>.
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
