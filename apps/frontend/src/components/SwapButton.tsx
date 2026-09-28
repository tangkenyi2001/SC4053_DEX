import { useState } from "react";
import { useAccount } from "wagmi";
import { useExecuteSwap } from "../hooks/useExecuteSwap";
import type { QuoteRequest, QuoteResponse } from "../types/quote";

interface Props {
  request: QuoteRequest | null;
  quote: QuoteResponse | undefined;
}

export function SwapButton({ request, quote }: Props) {
  const { isConnected } = useAccount();
  const { execute, isPending } = useExecuteSwap();
  const [txHash, setTxHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const disabled = !isConnected || !request || !quote || isPending;

  async function onClick() {
    if (!request || !quote) return;
    setError(null);
    try {
      const hash = await execute(request, quote);
      setTxHash(hash);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <div className="swap-action">
      <button disabled={disabled} onClick={onClick}>
        {!isConnected ? "Connect wallet to swap" : isPending ? "Confirming…" : "Swap"}
      </button>
      {txHash && <p className="tx">Submitted: {txHash}</p>}
      {error && <p className="err">{error}</p>}
    </div>
  );
}
