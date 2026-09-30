import { ArrowDownUp, Settings2, Wallet } from "lucide-react";
import { formatUnits } from "viem";
import { useEstimateFeesPerGas } from "wagmi";
import { TokenSelect, type TokenInfo } from "@/components/TokenSelect";
import { ChainSelect } from "@/components/ChainSelect";
import { SettingsPopover } from "@/components/SettingsPopover";
import { SettingChip } from "@/components/SettingChip";
import { useTokenBalance } from "@/hooks/useTokenBalance";
import { isNativeToken } from "@/lib/tokens";
import { formatAmount } from "@/lib/format";
import { cn } from "@/lib/utils";

// When paying with the native asset (ETH/BNB), "Max" must leave enough behind to pay for gas —
// otherwise the wallet's affordability check (gasLimit × maxFeePerGas + value > balance) fails and
// the tx is rejected/cancelled. We price the reserve against maxFeePerGas (NOT the base gas price —
// the wallet pays up to maxFee, ≈2× base + tip) times a gas-unit budget that covers the wallet's
// gas-limit buffer. Measured executeSwap gas: Ethereum ~270k, Arbitrum ~300k, BSC ~800k, Base ~1.25M
// (OKX routes there are heavier). The budget is chain-tiered: on L2s units are cheap so we reserve a
// generous 3M (clears Base + a 1.5× wallet buffer for a negligible cost); on Ethereum L1 each unit
// costs ~30-50× more, so a flat 3M would reserve ~0.001 ETH and zero out small balances — L1 swaps
// only use ~270k gas, so 800k is ample there. ERC-20 inputs pay gas from the separate native
// balance, so they use the full token balance.
const L1_GAS_RESERVE_UNITS = 800_000n; // Ethereum mainnet (chainId 1): expensive per unit, low usage
const L2_GAS_RESERVE_UNITS = 3_000_000n; // Arbitrum / Base / BSC: cheap per unit, heavier routes

function gasReserveUnits(chainId: number): bigint {
  return chainId === 1 ? L1_GAS_RESERVE_UNITS : L2_GAS_RESERVE_UNITS;
}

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
  onChainChange: (chainId: number) => void;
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
    onChainChange,
    className,
  } = props;

  const balance = useTokenBalance(tokenIn.address);
  const { data: fees } = useEstimateFeesPerGas({ chainId });
  const receive =
    expectedOutput !== undefined ? formatAmount(expectedOutput, tokenOut.decimals) : "";

  // Max spendable: full balance for ERC-20; balance minus a native gas reserve for ETH/BNB.
  function maxAmount(): string {
    if (!balance) return "";
    let spendable = balance.value;
    if (isNativeToken(tokenIn.address)) {
      // Price against the LARGER of maxFeePerGas (EIP-1559 chains) and gasPrice (legacy chains like
      // BSC, where the wallet may send a legacy tx priced by gasPrice) — whichever the wallet could
      // actually charge. Fall back to a 5% reserve if fees haven't loaded, so Max never hands over
      // the whole native balance.
      const maxFee = fees?.maxFeePerGas ?? 0n;
      const gp = fees?.gasPrice ?? 0n;
      const feePerGas = maxFee > gp ? maxFee : gp;
      const reserve = feePerGas > 0n ? feePerGas * gasReserveUnits(chainId) : balance.value / 20n;
      spendable = spendable > reserve ? spendable - reserve : 0n;
    }
    return formatUnits(spendable, balance.decimals);
  }

  // Trade-details values, shown as "—" until a quote exists so the block never collapses.
  const hasAmount = Boolean(amount) && Number(amount) > 0;
  const quoted = expectedOutput !== undefined && hasAmount;
  const rate =
    quoted && Number(amount) > 0
      ? Number(formatUnits(BigInt(expectedOutput!), tokenOut.decimals)) / Number(amount)
      : undefined;
  const rateText =
    rate === undefined
      ? "—"
      : `1 ${tokenIn.symbol} = ${(rate >= 1 ? rate.toLocaleString(undefined, { maximumFractionDigits: 4 }) : rate.toPrecision(4))} ${tokenOut.symbol}`;
  const minReceivedText = quoted
    ? `${formatAmount(((BigInt(expectedOutput!) * BigInt(10_000 - slippageBps)) / 10_000n).toString(), tokenOut.decimals)} ${tokenOut.symbol}`
    : "—";
  const slippageText = `${(slippageBps / 100).toFixed(2)}%`;
  const deadlineText =
    deadlineSeconds >= 60 ? `${Math.round(deadlineSeconds / 60)} min` : `${deadlineSeconds}s`;

  return (
    <div className={cn("flex flex-col rounded-2xl border border-border bg-card p-5 shadow-sm", className)}>
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-base font-semibold">Swap</h2>
        <div className="flex items-center gap-2">
          <ChainSelect value={chainId} onChange={onChainChange} />
          <SettingsPopover
            slippageBps={slippageBps}
            deadlineSeconds={deadlineSeconds}
            onSlippageChange={onSlippageChange}
            onDeadlineChange={onDeadlineChange}
            trigger={
              <button
                type="button"
                aria-label="Swap settings"
                title="Settings"
                className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Settings2 className="size-4" />
              </button>
            }
          />
        </div>
      </div>

      {/* input group */}
      <div>
      {/* You pay */}
      <div className="rounded-xl border border-border bg-background p-4">
        <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
          <span>You pay</span>
          {balance && (
            <button
              type="button"
              onClick={() => onAmountChange(maxAmount())}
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

      {/* Trade details — anchored to the bottom so the card fills its height with real info
          instead of an empty gap. Always rendered ("—" until quoted) to keep the height stable. */}
      <dl className="mt-auto space-y-2 pt-5 text-sm">
        <DetailRow label="Rate" value={rateText} muted={!quoted} />
        <DetailRow label="Minimum received" value={minReceivedText} muted={!quoted} />
        {/* These two are editable: the chip opens the settings popover for just that field. */}
        <div className="flex items-center justify-between">
          <dt className="text-muted-foreground">Slippage tolerance</dt>
          <dd>
            <SettingsPopover
              slippageBps={slippageBps}
              deadlineSeconds={deadlineSeconds}
              onSlippageChange={onSlippageChange}
              onDeadlineChange={onDeadlineChange}
              section="slippage"
              trigger={<SettingChip>{slippageText}</SettingChip>}
            />
          </dd>
        </div>
        <div className="flex items-center justify-between">
          <dt className="text-muted-foreground">Transaction deadline</dt>
          <dd>
            <SettingsPopover
              slippageBps={slippageBps}
              deadlineSeconds={deadlineSeconds}
              onSlippageChange={onSlippageChange}
              onDeadlineChange={onDeadlineChange}
              section="deadline"
              trigger={<SettingChip>{deadlineText}</SettingChip>}
            />
          </dd>
        </div>
      </dl>
    </div>
  );
}

function DetailRow({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("tabular font-medium", muted ? "text-muted-foreground" : "text-foreground")}>
        {value}
      </dd>
    </div>
  );
}
