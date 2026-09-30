import type { ReactNode } from "react";
import { Settings2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface Props {
  slippageBps: number;
  deadlineSeconds: number;
  onSlippageChange: (bps: number) => void;
  onDeadlineChange: (seconds: number) => void;
  /** Element that opens the popover. Defaults to a slippage pill (used by the bridge tab). */
  trigger?: ReactNode;
  /** Which editor(s) to show. A chip can open just its own; the gear opens both. */
  section?: "slippage" | "deadline" | "all";
}

const PRESETS = [10, 50, 100]; // 0.1% / 0.5% / 1%

export function SettingsPopover({
  slippageBps,
  deadlineSeconds,
  onSlippageChange,
  onDeadlineChange,
  trigger,
  section = "all",
}: Props) {
  const isPreset = PRESETS.includes(slippageBps);
  const high = slippageBps > 300;
  const showSlippage = section === "slippage" || section === "all";
  const showDeadline = section === "deadline" || section === "all";

  return (
    <Popover>
      <PopoverTrigger asChild>
        {trigger ?? (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Settings2 className="size-3.5" />
            {(slippageBps / 100).toFixed(2)}% slippage
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent align="end">
        <div className="space-y-4">
          {showSlippage && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Slippage tolerance</p>
              <div className="flex items-center gap-2">
                {PRESETS.map((bps) => (
                  <button
                    key={bps}
                    type="button"
                    onClick={() => onSlippageChange(bps)}
                    className={cn(
                      "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors",
                      slippageBps === bps
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary hover:bg-accent",
                    )}
                  >
                    {bps / 100}%
                  </button>
                ))}
                <div className="relative flex-1">
                  <Input
                    type="number"
                    min={0}
                    max={50}
                    step={0.1}
                    value={isPreset ? "" : slippageBps / 100}
                    placeholder="Custom"
                    onChange={(e) =>
                      onSlippageChange(Math.round(Math.max(0, Number(e.target.value)) * 100))
                    }
                    className="h-9 pr-6 text-right"
                  />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                    %
                  </span>
                </div>
              </div>
              {high && (
                <p className="text-xs text-destructive">
                  High slippage — your trade may be front-run.
                </p>
              )}
            </div>
          )}

          {showDeadline && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Transaction deadline</p>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  value={Math.round(deadlineSeconds / 60)}
                  onChange={(e) => onDeadlineChange(Math.max(60, Number(e.target.value) * 60))}
                  className="h-9 w-24"
                />
                <span className="text-sm text-muted-foreground">minutes</span>
              </div>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
