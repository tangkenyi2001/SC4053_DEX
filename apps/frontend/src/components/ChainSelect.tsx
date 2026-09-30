import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SUPPORTED_CHAINS, chainById, type ChainInfo } from "@/lib/chains";
import { cn } from "@/lib/utils";

/** Chain icon: real logo, falling back to the chain's color dot if the image fails. */
function ChainIcon({ chain, size }: { chain?: ChainInfo; size: number }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size };
  if (!chain || failed || !chain.logoURI) {
    return <span className="rounded-full" style={{ ...style, background: chain?.color ?? "#888" }} />;
  }
  return (
    <img
      src={chain.logoURI}
      alt=""
      className="rounded-full object-cover"
      style={style}
      onError={() => setFailed(true)}
    />
  );
}

interface Props {
  value: number; // selected chainId
  onChange: (chainId: number) => void;
}

/** Chain picker: a pill trigger opening the list of supported chains. */
export function ChainSelect({ value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const active = chainById(value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 text-sm font-semibold transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChainIcon chain={active} size={18} />
          {active?.name ?? "Select chain"}
          <ChevronDown className="size-4 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-2">
        <ul className="space-y-0.5">
          {SUPPORTED_CHAINS.map((c) => {
            const isActive = c.id === value;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    onChange(c.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent",
                    isActive && "bg-accent",
                  )}
                >
                  <ChainIcon chain={c} size={22} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{c.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {c.nativeSymbol} · chain {c.id}
                    </span>
                  </span>
                  {isActive && <Check className="size-4 text-primary" />}
                </button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
