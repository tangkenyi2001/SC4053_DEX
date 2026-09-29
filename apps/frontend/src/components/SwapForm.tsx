import { ArrowDownUp, Wallet } from "lucide-react";
import { formatUnits } from "viem";
import { TokenSelect, type TokenInfo } from "@/components/TokenSelect";
import { SettingsPopover } from "@/components/SettingsPopover";
import { useTokenBalance } from "@/hooks/useTokenBalance";
import { formatAmount } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Props {
  chainId: number;
  tokenIn: TokenInfo;
  tokenOut: TokenInfo;
  amount: string;
  expectedOutput?: string; // integer string, token_out smallest units
  isQuoting: boolean;
  slippageBps: number;
  deadlineSeconds: number;
  className?: string;
  onAmountChange: (v: string) => void;
  onTokenInChange: (t: TokenInfo) => void;
  onTokenOutChange: (t: TokenInfo) => void;
  onFlip: () => void;
  onSlippageChange: (bps: number) => void;
  onDeadlineChange: (s: number) => void;
}

export function SwapForm(props: Props) {
  const {
    chainId,
    tokenIn,
    tokenOut,
    amount,
    expectedOutput,
    isQuoting,
    slippageBps,
    deadlineSeconds,
    onAmountChange,
    onTokenInChange,
    onTokenOutChange,
    onFlip,
    onSlippageChange,
    onDeadlineChange,
    className,
  } = props;

  const balance = useTokenBalance(tokenIn.address);
  const receive =
    expectedOutput !== undefined ? formatAmount(expectedOutput, tokenOut.decimals) : "";

  return (
    <div className={cn("flex flex-col rounded-2xl border border-border bg-card p-5 shadow-sm", className)}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold">Swap</h2>
        <SettingsPopover
          slippageBps={slippageBps}
          deadlineSeconds={deadlineSeconds}
          onSlippageChange={onSlippageChange}
          onDeadlineChange={onDeadlineChange}
        />
      </div>

      {/* input group, vertically centered when the card is taller than its content */}
      <div className="my-auto">
      {/* You pay */}
      <div className="rounded-xl border border-border bg-background p-4">
        <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
          <span>You pay</span>
          {balance && (
            <button
              type="button"
              onClick={() => onAmountChange(formatUnits(balance.value, balance.decimals))}
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
            >
              <Wallet className="size-3" />
              <span className="tabular">{formatAmount(balance.value.toString(), balance.decimals, 4)}</span>
              <span className="font-semibold text-primary">Max</span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-3">
          <input
            inputMode="decimal"
            placeholder="0.0"
            value={amount}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "" || /^\d*\.?\d*$/.test(v)) onAmountChange(v);
            }}
            className="tabular min-w-0 flex-1 bg-transparent text-3xl font-semibold outline-none placeholder:text-muted-foreground/50"
          />
          <TokenSelect
            chainId={chainId}
            value={tokenIn}
            onChange={onTokenInChange}
            disabledAddresses={[tokenOut.address]}
          />
        </div>
      </div>

      {/* Flip */}
      <div className="relative z-10 -my-3 flex justify-center">
        <button
          type="button"
          onClick={onFlip}
          aria-label="Swap direction"
          className="rounded-xl border-4 border-card bg-secondary p-2 text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowDownUp className="size-4" />
        </button>
      </div>

      {/* You receive */}
      <div className="rounded-xl border border-border bg-background p-4">
        <div className="mb-2 text-xs text-muted-foreground">You receive (estimated)</div>
        <div className="flex items-center gap-3">
          <div
            className={cn(
              "tabular min-w-0 flex-1 truncate text-3xl font-semibold",
              receive ? "text-foreground" : "text-muted-foreground/50",
              isQuoting && "animate-pulse",
            )}
          >
            {receive || "0.0"}
          </div>
          <TokenSelect
            chainId={chainId}
            value={tokenOut}
            onChange={onTokenOutChange}
            disabledAddresses={[tokenIn.address]}
          />
        </div>
      </div>
      </div>
    </div>
  );
}
