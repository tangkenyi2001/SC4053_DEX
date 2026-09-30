import { useMemo, useState } from "react";
import { parseUnits, formatUnits } from "viem";
import { useAccount, useEstimateFeesPerGas } from "wagmi";
import { AlertCircle, ArrowDown, Clock, Loader2, Wallet } from "lucide-react";
import { ChainSelect } from "@/components/ChainSelect";
import { TokenSelect } from "@/components/TokenSelect";
import { BridgeButton } from "@/components/BridgeButton";
import { SettingsPopover } from "@/components/SettingsPopover";
import { useBridgeQuote } from "@/hooks/useBridgeQuote";
import { useTokenBalance } from "@/hooks/useTokenBalance";
import { SUPPORTED_CHAINS, chainName } from "@/lib/chains";
import { humanizeQuoteError } from "@/lib/errors";
import { formatAmount } from "@/lib/format";
import { providerLabel } from "@/lib/providers";
import { defaultBridgeToken, isNativeToken, type TokenInfo } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import type { BridgeRequest } from "@/types/quote";

const FROM_DEFAULT = 1; // Ethereum
const TO_DEFAULT = 42161; // Arbitrum

// LI.FI needs a real recipient to price a cross-chain route (the zero address 502s). Before the
// wallet connects we quote against this well-formed placeholder for INDICATIVE rates only — the
// output is address-independent, and connecting refetches with the real taker (queryKey includes
// it) before the button ever offers to execute.
const PREVIEW_TAKER = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

// Native-asset gas reserve for "Max" (see SwapForm): bridging via the router costs gas paid in the
// native asset, so Max on ETH/BNB must leave headroom (gasLimit × maxFeePerGas) behind rather than
// sending the whole balance. Chain-tiered unit budget: L1 units are ~30-50× pricier so a flat large
// budget would zero out small balances; L2 units are cheap so we reserve generously.
const L1_GAS_RESERVE_UNITS = 800_000n;
const L2_GAS_RESERVE_UNITS = 3_000_000n;

function gasReserveUnits(chainId: number): bigint {
  return chainId === 1 ? L1_GAS_RESERVE_UNITS : L2_GAS_RESERVE_UNITS;
}

function otherChain(exclude: number): number {
  return (SUPPORTED_CHAINS.find((c) => c.id !== exclude) ?? SUPPORTED_CHAINS[0]).id;
}

function humanDuration(seconds?: number | null): string | undefined {
  if (!seconds || seconds <= 0) return undefined;
  if (seconds < 90) return `~${seconds}s`;
  return `~${Math.round(seconds / 60)} min`;
}

export function BridgePanel() {
  const { address } = useAccount();
  const [fromChainId, setFromChainId] = useState(FROM_DEFAULT);
  const [toChainId, setToChainId] = useState(TO_DEFAULT);
  const [tokenIn, setTokenIn] = useState<TokenInfo>(() => defaultBridgeToken(FROM_DEFAULT));
  const [tokenOut, setTokenOut] = useState<TokenInfo>(() => defaultBridgeToken(TO_DEFAULT));
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(50);
  const [deadlineSeconds, setDeadlineSeconds] = useState(1800);

  const balance = useTokenBalance(tokenIn.address, fromChainId);
  const { data: fees } = useEstimateFeesPerGas({ chainId: fromChainId });

  // Max spendable: full balance for ERC-20; balance minus a native gas reserve for ETH/BNB.
  function maxAmount(): string {
    if (!balance) return "";
    let spendable = balance.value;
    if (isNativeToken(tokenIn.address)) {
      // Larger of maxFeePerGas (EIP-1559) and gasPrice (legacy, e.g. BSC) — see SwapForm.
      const maxFee = fees?.maxFeePerGas ?? 0n;
      const gp = fees?.gasPrice ?? 0n;
      const feePerGas = maxFee > gp ? maxFee : gp;
      const reserve = feePerGas > 0n ? feePerGas * gasReserveUnits(fromChainId) : balance.value / 20n;
      spendable = spendable > reserve ? spendable - reserve : 0n;
    }
    return formatUnits(spendable, balance.decimals);
  }

  function changeFromChain(next: number) {
    const dest = next === toChainId ? otherChain(next) : toChainId;
    setFromChainId(next);
    setTokenIn(defaultBridgeToken(next));
    if (dest !== toChainId) {
      setToChainId(dest);
      setTokenOut(defaultBridgeToken(dest));
    }
    setAmount("");
  }

  function changeToChain(next: number) {
    const src = next === fromChainId ? otherChain(next) : fromChainId;
    setToChainId(next);
    setTokenOut(defaultBridgeToken(next));
    if (src !== fromChainId) {
      setFromChainId(src);
      setTokenIn(defaultBridgeToken(src));
      setAmount("");
    }
  }

  function flip() {
    setFromChainId(toChainId);
    setToChainId(fromChainId);
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
    setAmount("");
  }

  const request = useMemo<BridgeRequest | null>(() => {
    if (!amount || Number(amount) <= 0 || fromChainId === toChainId) return null;
    let amountIn: string;
    try {
      amountIn = parseUnits(amount, tokenIn.decimals).toString();
    } catch {
      return null;
    }
    return {
      token_in: tokenIn.address,
      token_out: tokenOut.address,
      amount_in: amountIn,
      from_chain_id: fromChainId,
      to_chain_id: toChainId,
      slippage_bps: slippageBps,
      deadline_seconds: deadlineSeconds,
      taker: address ?? PREVIEW_TAKER,
    };
  }, [amount, tokenIn, tokenOut, fromChainId, toChainId, slippageBps, deadlineSeconds, address]);

  const { data: quote, isLoading, isFetching, error } = useBridgeQuote(request);
  const received = quote ? formatAmount(quote.expected_output, tokenOut.decimals) : "";

  return (
    <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section className="flex flex-col">
        <div className="flex flex-1 flex-col rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold">Bridge</h2>
            <SettingsPopover
              slippageBps={slippageBps}
              deadlineSeconds={deadlineSeconds}
              onSlippageChange={setSlippageBps}
              onDeadlineChange={setDeadlineSeconds}
            />
          </div>

          <div className="my-auto">
            {/* From */}
            <div className="rounded-xl border border-border bg-background p-4">
              {/* network header — separated from the amount zone by a divider */}
              <div className="mb-3 flex items-center justify-between border-b border-border pb-3">
                <span className="text-xs font-medium text-muted-foreground">From</span>
                <ChainSelect value={fromChainId} onChange={changeFromChain} />
              </div>
              <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
                <span>You send</span>
                {balance && (
                  <button
                    type="button"
                    onClick={() => setAmount(maxAmount())}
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
                    if (v === "" || /^\d*\.?\d*$/.test(v)) setAmount(v);
                  }}
                  className="tabular min-w-0 flex-1 bg-transparent text-3xl font-semibold outline-none placeholder:text-muted-foreground/50"
                />
                <TokenSelect chainId={fromChainId} value={tokenIn} onChange={setTokenIn} />
              </div>
            </div>

            {/* Flip */}
            <div className="relative z-10 -my-3 flex justify-center">
              <button
                type="button"
                onClick={flip}
                aria-label="Swap direction"
                className="rounded-xl border-4 border-card bg-secondary p-2 text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ArrowDown className="size-4" />
              </button>
            </div>

            {/* To */}
            <div className="rounded-xl border border-border bg-background p-4">
              {/* network header — separated from the amount zone by a divider */}
              <div className="mb-3 flex items-center justify-between border-b border-border pb-3">
                <span className="text-xs font-medium text-muted-foreground">To</span>
                <ChainSelect value={toChainId} onChange={changeToChain} />
              </div>
              <div className="mb-2 text-xs text-muted-foreground">You receive (estimated)</div>
              <div className="flex items-center gap-3">
                <div
                  className={cn(
                    "tabular min-w-0 flex-1 truncate text-3xl font-semibold",
                    received ? "text-foreground" : "text-muted-foreground/50",
                    isLoading && "animate-pulse",
                  )}
                >
                  {received || "0.0"}
                </div>
                <TokenSelect chainId={toChainId} value={tokenOut} onChange={setTokenOut} />
              </div>
            </div>
          </div>
        </div>
        <BridgeButton
          fromChainId={fromChainId}
          request={request}
          quote={quote}
          tokenIn={tokenIn}
          isQuoting={isLoading}
        />
      </section>

      {/* Route details */}
      <section>
        {error ? (
          <Panel tone="error">
            <AlertCircle className="size-5" />
            {humanizeQuoteError(error)}
          </Panel>
        ) : quote ? (
          <BridgeDetails
            tool={quote.winner.tool ?? providerLabel(quote.winner.provider)}
            output={received}
            floor={formatAmount(quote.minimum_output, tokenOut.decimals)}
            symbol={tokenOut.symbol}
            toChainId={toChainId}
            toUsd={quote.winner.to_amount_usd}
            gasUsd={quote.winner.gas_cost_usd}
            feeUsd={quote.winner.fee_cost_usd}
            duration={humanDuration(quote.winner.estimated_duration_s)}
            routerMode={Boolean(quote.router_address)}
            protocolFee={
              quote.fee && quote.fee !== "0"
                ? `${formatAmount(quote.fee, tokenIn.decimals)} ${tokenIn.symbol}`
                : undefined
            }
            isUpdating={isFetching}
          />
        ) : isLoading ? (
          <Panel>
            <Loader2 className="size-5 animate-spin" />
            Finding the best bridge…
          </Panel>
        ) : (
          <Panel>Enter an amount to bridge across chains.</Panel>
        )}
      </section>
    </div>
  );
}

function BridgeDetails(props: {
  tool: string;
  output: string;
  floor: string;
  symbol: string;
  toChainId: number;
  toUsd?: number | null;
  gasUsd?: number | null;
  feeUsd?: number | null;
  duration?: string;
  routerMode: boolean;
  protocolFee?: string;
  isUpdating: boolean;
}) {
  const { tool, output, floor, symbol, toChainId, toUsd, gasUsd, feeUsd, duration, routerMode, protocolFee, isUpdating } =
    props;
  const totalCost = (gasUsd ?? 0) + (feeUsd ?? 0);
  return (
    <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-base font-semibold">Best route</h3>
        {isUpdating && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>
      <div className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-sm">
        <span className="text-muted-foreground">via</span>
        <span className="font-semibold capitalize">{tool}</span>
      </div>
      <dl className="mt-3 space-y-2 text-sm">
        <Row label={`Receive on ${chainName(toChainId)}`}>
          <span className="tabular font-medium">
            {output} {symbol}
          </span>
        </Row>
        <Row label="Guaranteed minimum">
          <span className="tabular font-medium">
            {floor} {symbol}
          </span>
        </Row>
        {toUsd != null && (
          <Row label="Value out">
            <span className="tabular">${toUsd.toFixed(2)}</span>
          </Row>
        )}
        {duration && (
          <Row label="Estimated time">
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" /> {duration}
            </span>
          </Row>
        )}
        {totalCost > 0 && (
          <Row label="Network + bridge fees">
            <span className="tabular">${totalCost.toFixed(2)}</span>
          </Row>
        )}
        {protocolFee && (
          <Row label="Protocol fee">
            <span className="tabular">{protocolFee}</span>
          </Row>
        )}
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">
        {routerMode
          ? "Settled through our AggregatorRouter (on-chain target allowlist + custody); the destination minimum is enforced by the bridge on the far chain."
          : "Executed directly against the bridge (not our router); the guaranteed minimum is enforced on-chain."}
      </p>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Panel({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "error" }) {
  return (
    <div
      className={cn(
        "flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card p-6 text-center text-sm",
        tone === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {children}
    </div>
  );
}
