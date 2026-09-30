import { useMemo, useState } from "react";
import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { erc20Abi, isAddress } from "viem";
import { useReadContracts } from "wagmi";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { TokenBadge } from "@/components/TokenBadge";
import { useTokenList } from "@/hooks/useTokenList";
import { colorFor, tokensForChain, type TokenInfo } from "@/lib/tokens";
import { cn } from "@/lib/utils";

export { type TokenInfo };

interface Props {
  value: TokenInfo;
  onChange: (t: TokenInfo) => void;
  chainId: number;
  /** Tokens that can't be picked here (e.g. the other side of the pair). */
  disabledAddresses?: string[];
}

const MAX_RESULTS = 60;

/** Token picker: searchable per-chain list (curated + LI.FI), plus paste-any-address resolution. */
export function TokenSelect({ value, onChange, chainId, disabledAddresses = [] }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const { data: list } = useTokenList(chainId);
  const tokens = list ?? tokensForChain(chainId);

  const disabled = new Set(disabledAddresses.map((a) => a.toLowerCase()));
  const q = query.trim().toLowerCase();

  const results = useMemo(() => {
    const base = q
      ? tokens.filter(
          (t) =>
            t.symbol.toLowerCase().includes(q) ||
            t.name.toLowerCase().includes(q) ||
            t.address.toLowerCase().includes(q),
        )
      : tokens;
    return base.slice(0, MAX_RESULTS);
  }, [tokens, q]);

  // Arbitrary token: a valid address not already in the list -> resolve its ERC-20 metadata on-chain.
  const queryAddr = query.trim();
  const isUnknownAddress =
    isAddress(queryAddr) && !tokens.some((t) => t.address.toLowerCase() === queryAddr.toLowerCase());

  const { data: meta, isLoading: metaLoading } = useReadContracts({
    allowFailure: true,
    contracts: isUnknownAddress
      ? [
          { address: queryAddr as `0x${string}`, abi: erc20Abi, functionName: "symbol", chainId },
          { address: queryAddr as `0x${string}`, abi: erc20Abi, functionName: "decimals", chainId },
          { address: queryAddr as `0x${string}`, abi: erc20Abi, functionName: "name", chainId },
        ]
      : [],
    query: { enabled: isUnknownAddress },
  });

  const symbolRes = meta?.[0];
  const decimalsRes = meta?.[1];
  const nameRes = meta?.[2];
  const resolved: TokenInfo | undefined =
    isUnknownAddress && symbolRes?.status === "success" && decimalsRes?.status === "success"
      ? {
          symbol: String(symbolRes.result),
          name: nameRes?.status === "success" ? String(nameRes.result) : String(symbolRes.result),
          address: queryAddr,
          decimals: Number(decimalsRes.result),
          chainId,
          color: colorFor(queryAddr),
        }
      : undefined;

  function pick(t: TokenInfo) {
    onChange(t);
    setOpen(false);
    setQuery("");
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full bg-secondary px-2.5 py-1.5 text-sm font-semibold transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <TokenBadge address={value.address} symbol={value.symbol} logoURI={value.logoURI} size={22} />
          {value.symbol}
          <ChevronDown className="size-4 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-2">
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or paste address"
            className="pl-8"
          />
        </div>
        <ul className="max-h-64 space-y-0.5 overflow-y-auto">
          {results.map((t) => {
            const isDisabled = disabled.has(t.address.toLowerCase());
            const isActive = t.address.toLowerCase() === value.address.toLowerCase();
            return (
              <li key={`${t.chainId}-${t.address}`}>
                <button
                  type="button"
                  disabled={isDisabled}
                  onClick={() => pick(t)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40",
                    isActive && "bg-accent",
                  )}
                >
                  <TokenBadge address={t.address} symbol={t.symbol} logoURI={t.logoURI} size={30} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t.symbol}</span>
                    <span className="block truncate text-xs text-muted-foreground">{t.name}</span>
                  </span>
                  {isActive && <Check className="size-4 text-primary" />}
                </button>
              </li>
            );
          })}

          {isUnknownAddress && metaLoading && (
            <li className="flex items-center justify-center gap-2 px-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Looking up token…
            </li>
          )}
          {resolved && !disabled.has(resolved.address.toLowerCase()) && (
            <li>
              <button
                type="button"
                onClick={() => pick(resolved)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent"
              >
                <TokenBadge address={resolved.address} symbol={resolved.symbol} size={30} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium">{resolved.symbol}</span>
                  <span className="block truncate text-xs text-muted-foreground">{resolved.name}</span>
                </span>
                <span className="text-xs font-semibold text-primary">Add</span>
              </button>
            </li>
          )}
          {isUnknownAddress && !metaLoading && !resolved && (
            <li className="px-2 py-6 text-center text-sm text-muted-foreground">
              Not an ERC-20 on this chain
            </li>
          )}
          {results.length === 0 && !isUnknownAddress && (
            <li className="px-2 py-6 text-center text-sm text-muted-foreground">No tokens found</li>
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
