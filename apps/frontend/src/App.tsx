import { useEffect, useMemo, useState } from "react";
import { parseUnits } from "viem";
import { useAccount, useChainId, useSwitchChain } from "wagmi";
import { AlertCircle, Loader2 } from "lucide-react";
import { WalletConnect } from "@/components/WalletConnect";
import { SwapForm } from "@/components/SwapForm";
import { SwapButton } from "@/components/SwapButton";
import { ProviderPanel } from "@/components/ProviderPanel";
import { RoutePanel } from "@/components/RoutePanel";
import { BridgePanel } from "@/components/BridgePanel";
import { useQuote } from "@/hooks/useQuote";
import { humanizeQuoteError } from "@/lib/errors";
import { CHAINS_BY_ID, DEFAULT_CHAIN_ID } from "@/lib/chains";
import { defaultPair, type TokenInfo } from "@/lib/tokens";
import { cn } from "@/lib/utils";
import type { QuoteRequest } from "@/types/quote";

type Mode = "swap" | "bridge";

export default function App() {
  const { address, isConnected } = useAccount();
  const { switchChain } = useSwitchChain();
  const walletChainId = useChainId();
  const [mode, setMode] = useState<Mode>("swap");
  // The active chain FOLLOWS the connected wallet (single source of truth) so there's no "switch
  // network" mismatch; `pickedChain` only drives the UI while disconnected.
  const [pickedChain, setPickedChain] = useState<number>(DEFAULT_CHAIN_ID);
  const chainId =
    isConnected && CHAINS_BY_ID[walletChainId] ? walletChainId : pickedChain;

  const [tokenIn, setTokenIn] = useState<TokenInfo>(
    () => defaultPair(DEFAULT_CHAIN_ID)[0],
  );
  const [tokenOut, setTokenOut] = useState<TokenInfo>(
    () => defaultPair(DEFAULT_CHAIN_ID)[1],
  );
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(50);
  // 30 min: the router enforces this absolute deadline, and it must outlast the whole build→broadcast
  // window — MetaMask Smart Transactions hold the tx in a private relay and the Blockaid review adds
  // delay, so a tight 10-min deadline can lapse and revert (DeadlineExpired). Providers embed a much
  // longer deadline (OKX ~1h), so ours is the binding one; 30 min leaves ample headroom.
  const [deadlineSeconds, setDeadlineSeconds] = useState(1800);
  // Route the user picked in the panel (undefined = execute the best/winner).
  const [selectedProvider, setSelectedProvider] = useState<string>();

  // When the active chain changes (wallet switched, or picked while disconnected), reset the pair to
  // that chain's defaults and clear the amount — tokens are chain-specific.
  useEffect(() => {
    const [tin, tout] = defaultPair(chainId);
    setTokenIn(tin);
    setTokenOut(tout);
    setAmount("");
  }, [chainId]);

  // A new pair/chain means a different candidate set — drop any stale route pick.
  useEffect(() => {
    setSelectedProvider(undefined);
  }, [tokenIn.address, tokenOut.address, chainId]);

  // The chain pill just asks the wallet to switch; the app follows via `chainId` above.
  function handleChainChange(next: number) {
    if (next === chainId) return;
    setPickedChain(next);
    if (isConnected) switchChain({ chainId: next });
  }

  const request = useMemo<QuoteRequest | null>(() => {
    if (!amount || Number(amount) <= 0) return null;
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
      chain_id: chainId,
      slippage_bps: slippageBps,
      deadline_seconds: deadlineSeconds,
      taker: address,
    };
  }, [
    amount,
    tokenIn,
    tokenOut,
    chainId,
    slippageBps,
    deadlineSeconds,
    address,
  ]);

  const { data: quote, isLoading, isFetching, error } = useQuote(request);

  // The route shown in the form follows the user's pick (winner unless they chose another).
  const chosen = useMemo(() => {
    if (!quote) return undefined;
    return (
      quote.candidates.find((c) => c.provider === selectedProvider) ??
      quote.winner
    );
  }, [quote, selectedProvider]);
  const chosenOutput = chosen?.amount_out ?? quote?.expected_output;

  function flip() {
    setTokenIn(tokenOut);
    setTokenOut(tokenIn);
  }

  return (
    <div className="min-h-full">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
        <div className="flex items-center gap-2.5">
          <div className="size-12 overflow-hidden rounded-full bg-white shadow-sm">
            <img src="/logo.jpeg" alt="" className="size-full translate-y-1 object-cover" />
          </div>
          <span className="text-xl font-semibold text-black">Alpha Force DEX</span>
        </div>
        <div className="flex items-center gap-2">
          <WalletConnect />
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 pb-16">
        <ModeTabs mode={mode} onChange={setMode} />
        {mode === "bridge" ? (
          <BridgePanel />
        ) : (
          <>
            {/* Top row: swap form + best-execution card */}
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              {/* Left: swap form */}
              <section className="flex flex-col">
                <SwapForm
                  className="flex-1"
                  chainId={chainId}
                  tokenIn={tokenIn}
                  tokenOut={tokenOut}
                  amount={amount}
                  expectedOutput={chosenOutput}
                  isQuoting={isLoading}
                  slippageBps={slippageBps}
                  deadlineSeconds={deadlineSeconds}
                  onAmountChange={setAmount}
                  onTokenInChange={setTokenIn}
                  onTokenOutChange={setTokenOut}
                  onFlip={flip}
                  onSlippageChange={setSlippageBps}
                  onDeadlineChange={setDeadlineSeconds}
                  onChainChange={handleChainChange}
                />
                <SwapButton
                  chainId={chainId}
                  request={request}
                  quote={quote}
                  tokenIn={tokenIn}
                  selectedProvider={selectedProvider}
                  slippageBps={slippageBps}
                />
              </section>

              {/* Right: best-execution card (winner only) */}
              <section>
                {error ? (
                  <PanelMessage tone="error">
                    <AlertCircle className="size-5" />
                    {humanizeQuoteError(error)}
                  </PanelMessage>
                ) : quote ? (
                  <ProviderPanel
                    quote={quote}
                    tokenOut={tokenOut}
                    isUpdating={isFetching}
                    selectedProvider={selectedProvider}
                    onSelect={setSelectedProvider}
                  />
                ) : isLoading ? (
                  <PanelMessage>
                    <Loader2 className="size-5 animate-spin" />
                    Racing providers…
                  </PanelMessage>
                ) : (
                  <PanelMessage>
                    Enter an amount to see the best route.
                  </PanelMessage>
                )}
              </section>
            </div>

            {/* Full-width: fynd/Tycho route (Framing A) */}
            {quote && !error && (
              <RoutePanel
                quote={quote}
                tokenIn={tokenIn}
                tokenOut={tokenOut}
                chainId={chainId}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}

function ModeTabs({
  mode,
  onChange,
}: {
  mode: Mode;
  onChange: (m: Mode) => void;
}) {
  return (
    <div className="inline-flex rounded-xl border border-border bg-card p-1">
      {(["swap", "bridge"] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={cn(
            "rounded-lg px-5 py-1.5 text-sm font-semibold capitalize transition-colors",
            mode === m
              ? "bg-secondary text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

function PanelMessage({
  children,
  tone = "muted",
}: {
  children: React.ReactNode;
  tone?: "muted" | "error";
}) {
  return (
    <div
      className={`flex min-h-48 flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card p-6 text-center text-sm ${
        tone === "error" ? "text-destructive" : "text-muted-foreground"
      }`}
    >
      {children}
    </div>
  );
}
