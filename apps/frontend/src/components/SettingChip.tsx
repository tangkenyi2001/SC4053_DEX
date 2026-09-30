import { forwardRef, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

/** A small, clearly-clickable value chip used as a settings-popover trigger (value + chevron). */
export const SettingChip = forwardRef<HTMLButtonElement, { children: ReactNode }>(
  function SettingChip({ children, ...props }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        {...props}
        className="tabular inline-flex items-center gap-1 rounded-lg border border-border bg-secondary px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {children}
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>
    );
  },
);
