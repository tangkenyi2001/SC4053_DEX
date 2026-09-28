import { useMemo, useState } from "react";
import { parseUnits } from "viem";
import { useAccount } from "wagmi";
import { WalletConnect } from "./components/WalletConnect";
import { TokenSelect, COMMON_TOKENS, type TokenInfo } from "./components/TokenSelect";
import { AmountInput } from "./components/AmountInput";
import { SlippageDeadline } from "./components/SlippageDeadline";
import { QuoteCard } from "./components/QuoteCard";
import { SwapButton } from "./components/SwapButton";
import { useQuote } from "./hooks/useQuote";
import type { QuoteRequest } from "./types/quote";

export default function App() {
  const { address } = useAccount();
  const [tokenIn, setTokenIn] = useState<TokenInfo>(COMMON_TOKENS[0]);
  const [tokenOut, setTokenOut] = useState<TokenInfo>(COMMON_TOKENS[1]);
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(50);
  const [deadlineSeconds, setDeadlineSeconds] = useState(600);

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
      slippage_bps: slippageBps,
      deadline_seconds: deadlineSeconds,
      taker: address,
    };
  }, [amount, tokenIn, tokenOut, slippageBps, deadlineSeconds, address]);

  const { data: quote, isFetching, error } = useQuote(request);

  return (
    <main className="app">
      <header>
        <h1>Meta-DEX Aggregator</h1>
        <WalletConnect />
      </header>

      <section className="swap-box">
        <TokenSelect label="You pay" value={tokenIn} onChange={setTokenIn} />
        <AmountInput label={`Amount (${tokenIn.symbol})`} value={amount} onChange={setAmount} />
        <TokenSelect label="You receive" value={tokenOut} onChange={setTokenOut} />

        <SlippageDeadline
          slippageBps={slippageBps}
          deadlineSeconds={deadlineSeconds}
          onSlippageChange={setSlippageBps}
          onDeadlineChange={setDeadlineSeconds}
        />

        {isFetching && <p className="muted">Racing providers…</p>}
        {error && <p className="err">{(error as Error).message}</p>}
        {quote && (
          <QuoteCard
            quote={quote}
            tokenOutSymbol={tokenOut.symbol}
            tokenOutDecimals={tokenOut.decimals}
          />
        )}

        <SwapButton request={request} quote={quote} />
      </section>
    </main>
  );
}
