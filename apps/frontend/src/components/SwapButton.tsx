import { useEffect, useRef, useState } from "react";
import {
  useAccount,
  useChainId,
  useConnect,
  useReadContract,
  useSwitchChain,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";
import { erc20Abi } from "viem";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useExecuteSwap } from "@/hooks/useExecuteSwap";
import { useTokenBalance } from "@/hooks/useTokenBalance";
import { chainName, explorerTxUrl, routerAddressFor } from "@/lib/chains";
import { humanizeSwapError } from "@/lib/errors";
import { isNativeToken, type TokenInfo } from "@/lib/tokens";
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
  const { address, isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const connectedChainId = useChainId();
  const { switchChain } = useSwitchChain();
  const { execute, isPending } = useExecuteSwap();
  const { writeContractAsync, isPending: isApproving } = useWriteContract();
  const queryClient = useQueryClient();
  const balance = useTokenBalance(tokenIn.address, chainId);
  const router = routerAddressFor(chainId);
  const nativeIn = isNativeToken(tokenIn.address); // native ETH/BNB needs no ERC-20 approval

  const [txHash, setTxHash] = useState<`0x${string}` | undefined>();
  const [approveHash, setApproveHash] = useState<`0x${string}` | undefined>();
  const receipt = useWaitForTransactionReceipt({ hash: txHash, chainId });
  const approveReceipt = useWaitForTransactionReceipt({ hash: approveHash, chainId });
  const toastId = useRef<string | number | undefined>();

  // Allowance the router needs to pull tokenIn via transferFrom (approve the router, not the
  // provider spender — the router takes custody, then approves the provider internally).
  const allowanceQuery = useReadContract({
    abi: erc20Abi,
    address: tokenIn.address as `0x${string}`,
    functionName: "allowance",
    args: address && router ? [address, router] : undefined,
    chainId,
    query: { enabled: Boolean(isConnected && router && address && !nativeIn) },
  });
  const allowance = allowanceQuery.data as bigint | undefined;

  // Swap tx lifecycle as toasts with an explorer link (for the quoted chain).
  useEffect(() => {
    if (!txHash) return;
    const url = explorerTxUrl(chainId, txHash);
    if (receipt.isLoading) {
      toastId.current = toast.loading("Swap submitted — waiting for confirmation…", {
        action: { label: "View", onClick: () => window.open(url, "_blank") },
      });
    } else if (receipt.isSuccess && receipt.data?.status === "success") {
      toast.success("Swap confirmed", {
        id: toastId.current,
        action: { label: "View", onClick: () => window.open(url, "_blank") },
      });
      setTxHash(undefined);
      queryClient.invalidateQueries(); // refresh balances/allowance so the UI reflects the swap
      // A REVERTED tx still produces a receipt, so `isSuccess` only means "receipt fetched" —
      // the on-chain outcome lives in `receipt.data.status`. `isError` covers the receipt never
      // arriving (RPC failure / replacement); the revert case must be checked explicitly or the
      // user is told a failed swap succeeded.
    } else if (receipt.isError || receipt.data?.status === "reverted") {
      toast.error("Swap failed on-chain", {
        id: toastId.current,
        description: "The transaction reverted — your funds were not swapped.",
        action: { label: "View", onClick: () => window.open(url, "_blank") },
      });
      setTxHash(undefined);
      queryClient.invalidateQueries(); // a revert still burned gas: refresh the native balance
    }
  }, [txHash, chainId, receipt.isLoading, receipt.isSuccess, receipt.isError, receipt.data?.status]);

  // After an approval confirms, re-read the allowance so the button flips to "Swap".
  useEffect(() => {
    if (approveReceipt.isSuccess) {
      allowanceQuery.refetch();
      setApproveHash(undefined);
      toast.success(`${tokenIn.symbol} approved`);
    }
  }, [approveReceipt.isSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  const routerConfigured = Boolean(router);
  const wrongNetwork = isConnected && connectedChainId !== chainId;
  const hasAmount = Boolean(request && quote);
  const insufficient =
    hasAmount && balance !== undefined && request
      ? balance.value < BigInt(request.amount_in)
      : false;
  const needsApproval =
    !nativeIn && hasAmount && request && allowance !== undefined
      ? allowance < BigInt(request.amount_in)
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
  } else if (isApproving || isPending || receipt.isLoading || approveReceipt.isLoading) {
    label = receipt.isLoading
      ? "Confirming…"
      : approveReceipt.isLoading
        ? "Approving…"
        : "Check wallet…";
    disabled = true;
  } else if (needsApproval) {
    label = `Approve ${tokenIn.symbol}`;
  }

  async function onApprove() {
    if (!request || !router) return;
    try {
      setApproveHash(
        await writeContractAsync({
          abi: erc20Abi,
          address: tokenIn.address as `0x${string}`,
          functionName: "approve",
          args: [router, BigInt(request.amount_in)],
          chainId,
        }),
      );
    } catch (e) {
      toast.error(humanizeSwapError(e));
    }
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
      // White-box CTA (matches the cards): override the default primary fill.
      className="mt-4 w-full border border-border bg-card text-base font-semibold text-card-foreground shadow-sm hover:border-black hover:bg-black hover:text-white disabled:opacity-100 disabled:text-muted-foreground disabled:hover:border-border disabled:hover:bg-card disabled:hover:text-muted-foreground"
      disabled={disabled}
      onClick={action ?? (needsApproval ? onApprove : onSwap)}
    >
      {label}
    </Button>
  );
}
