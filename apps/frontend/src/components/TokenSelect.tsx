import { useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { TokenBadge } from "@/components/TokenBadge";
import { COMMON_TOKENS, type TokenInfo } from "@/lib/tokens";
import { cn } from "@/lib/utils";

export { COMMON_TOKENS, type TokenInfo };

interface Props {
  value: TokenInfo;
  onChange: (t: TokenInfo) => void;
  /** Tokens that can't be picked here (e.g. the other side of the pair). */
  disabledAddresses?: string[];
}

/** Token picker: a pill trigger opening a searchable list (real list is TODO). */
export function TokenSelect({ value, onChange, disabledAddresses = [] }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  const disabled = new Set(disabledAddresses.map((a) => a.toLowerCase()));
  const q = query.trim().toLowerCase();
  const results = COMMON_TOKENS.filter(
    (t) =>
      !q ||
      t.symbol.toLowerCase().includes(q) ||
      t.name.toLowerCase().includes(q) ||
      t.address.toLowerCase().includes(q),
  );

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full bg-secondary px-2.5 py-1.5 text-sm font-semibold transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <TokenBadge address={value.address} symbol={value.symbol} size={22} />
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
              <li key={t.address}>
                <button
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    onChange(t);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40",
                    isActive && "bg-accent",
                  )}
                >
                  <TokenBadge address={t.address} symbol={t.symbol} size={30} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{t.symbol}</span>
                    <span className="block truncate text-xs text-muted-foreground">{t.name}</span>
                  </span>
                  {isActive && <Check className="size-4 text-primary" />}
                </button>
              </li>
            );
          })}
          {results.length === 0 && (
            <li className="px-2 py-6 text-center text-sm text-muted-foreground">No tokens found</li>
          )}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
