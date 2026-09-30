import { useEffect, useRef, useState } from "react";
import { useAccount, useChainId, useConnect, useSwitchChain, useWaitForTransactionReceipt } from "wagmi";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useExecuteSwap } from "@/hooks/useExecuteSwap";
import { useTokenBalance } from "@/hooks/useTokenBalance";
import { chainName, explorerTxUrl, routerAddressFor } from "@/lib/chains";
import { humanizeSwapError } from "@/lib/errors";
import type { TokenInfo } from "@/lib/tokens";
import type { QuoteRequest, QuoteResponse } from "@/types/quote";

interface Props {
  chainId: number; // the selected/quoted chain
  request: QuoteRequest | null;
  quote: QuoteResponse | undefined;
  tokenIn: TokenInfo;
  selectedProvider?: string; // route the user picked (undefined = best/winner)
  slippageBps: number;
}

export function SwapButton({ chainId, request, quote, tokenIn, selectedProvider, slippageBps }: Props) {
  const { isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const connectedChainId = useChainId();
  const { switchChain } = useSwitchChain();
  const { execute, isPending } = useExecuteSwap();
  const balance = useTokenBalance(tokenIn.address);

  const [txHash, setTxHash] = useState<`0x${string}` | undefined>();
  const receipt = useWaitForTransactionReceipt({ hash: txHash });
  const toastId = useRef<string | number | undefined>();

  // Surface tx lifecycle as toasts with an explorer link (for the quoted chain).
  useEffect(() => {
    if (!txHash) return;
    const url = explorerTxUrl(chainId, txHash);
    if (receipt.isLoading) {
      toastId.current = toast.loading("Swap submitted — waiting for confirmation…", {
        action: { label: "View", onClick: () => window.open(url, "_blank") },
      });
    } else if (receipt.isSuccess) {
      toast.success("Swap confirmed", {
        id: toastId.current,
        action: { label: "View", onClick: () => window.open(url, "_blank") },
      });
      setTxHash(undefined);
    } else if (receipt.isError) {
      toast.error("Swap failed on-chain", {
        id: toastId.current,
        action: { label: "View", onClick: () => window.open(url, "_blank") },
      });
      setTxHash(undefined);
    }
  }, [txHash, chainId, receipt.isLoading, receipt.isSuccess, receipt.isError]);

  const routerConfigured = Boolean(routerAddressFor(chainId));
  const wrongNetwork = isConnected && connectedChainId !== chainId;
  const hasAmount = Boolean(request && quote);
  const insufficient =
    hasAmount && balance !== undefined && request
      ? balance.value < BigInt(request.amount_in)
      : false;

  // Decide the single most relevant action/label.
  let label = "Swap";
  let action: (() => void) | undefined;
  let disabled = false;

  if (!routerConfigured) {
    label = "Router not configured";
    disabled = true;
  } else if (!isConnected) {
    label = "Connect wallet";
    action = () => connectors[0] && connect({ connector: connectors[0] });
  } else if (wrongNetwork) {
    label = `Switch to ${chainName(chainId)}`;
    action = () => switchChain({ chainId });
  } else if (!hasAmount) {
    label = "Enter an amount";
    disabled = true;
  } else if (insufficient) {
    label = `Insufficient ${tokenIn.symbol}`;
    disabled = true;
  } else if (isPending || receipt.isLoading) {
    label = receipt.isLoading ? "Confirming…" : "Check wallet…";
    disabled = true;
  }

  async function onSwap() {
    if (!request || !quote) return;
    // Execute the route the user picked (or the best), with its own minOut for the shown slippage.
    const chosen = quote.candidates.find((c) => c.provider === selectedProvider) ?? quote.winner;
    const minOut = (BigInt(chosen.amount_out) * BigInt(10_000 - slippageBps)) / 10_000n;
    try {
      const hash = await execute(request, chosen, minOut, quote.deadline);
      setTxHash(hash);
    } catch (e) {
      toast.error(humanizeSwapError(e));
    }
  }

  return (
    <Button
      size="lg"
      className="mt-4 w-full text-base"
      disabled={disabled}
      onClick={action ?? onSwap}
    >
      {label}
    </Button>
  );
}
