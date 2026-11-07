import { useEffect, useRef, useState } from "react";
import {
  useAccount,
  useChainId,
  useConnect,
  useReadContract,
  useSwitchChain,
  useWaitForTransactionReceipt,
} from "wagmi";
import { erc20Abi } from "viem";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { resolveRouter, useExecuteBridge } from "@/hooks/useExecuteBridge";
import { useTokenBalance } from "@/hooks/useTokenBalance";
import { chainName, explorerTxUrl, isTrustedBridgeTarget, lifiScanUrl } from "@/lib/chains";
import { humanizeSwapError } from "@/lib/errors";
import type { TokenInfo } from "@/lib/tokens";
import type { BridgeRequest, BridgeResponse } from "@/types/quote";

interface Props {
  fromChainId: number;
  request: BridgeRequest | null;
  quote: BridgeResponse | undefined;
  tokenIn: TokenInfo;
  isQuoting: boolean;
}

const NATIVE_SENTINEL = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee";

function isNative(address: string): boolean {
  const a = address.toLowerCase();
  return a === NATIVE_SENTINEL || /^0x0+$/.test(a);
}

export function BridgeButton({ fromChainId, request, quote, tokenIn, isQuoting }: Props) {
  const { address, isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const connectedChainId = useChainId();
  const { switchChain } = useSwitchChain();
  const { approve, bridge, isApproving, isBridging } = useExecuteBridge();
  const balance = useTokenBalance(tokenIn.address, fromChainId);
  const queryClient = useQueryClient();

  const nativeIn = isNative(tokenIn.address);
  const trusted = isTrustedBridgeTarget(quote?.target_contract);
  // Router mode vs direct mode: also flags a quote naming a router we don't recognize (block it).
  const routing = request && quote ? resolveRouter(request, quote) : null;
  const routerMismatch = routing?.mismatch ?? false;
  // The spender to approve: the router (router mode) or the bridge provider's own spender (direct).
  const spender = routing?.router ?? (quote?.allowance_target as `0x${string}` | undefined);

  // Allowance for the resolved spender (ERC-20 tokens only).
  const allowanceQuery = useReadContract({
    abi: erc20Abi,
    address: tokenIn.address as `0x${string}`,
    functionName: "allowance",
    args: address && spender ? [address, spender] : undefined,
    chainId: fromChainId,
    query: { enabled: Boolean(isConnected && quote && trusted && !routerMismatch && !nativeIn && address && spender) },
  });

  const [bridgeHash, setBridgeHash] = useState<`0x${string}` | undefined>();
  const [approveHash, setApproveHash] = useState<`0x${string}` | undefined>();
  const bridgeReceipt = useWaitForTransactionReceipt({ hash: bridgeHash, chainId: fromChainId });
  const approveReceipt = useWaitForTransactionReceipt({ hash: approveHash, chainId: fromChainId });
  const toastId = useRef<string | number | undefined>();

  // Bridge tx lifecycle: link to LI.FI's cross-chain status page (the source tx confirming is NOT
  // delivery — the destination leg lands minutes later).
  useEffect(() => {
    if (!bridgeHash) return;
    const scan = lifiScanUrl(bridgeHash);
    if (bridgeReceipt.isLoading) {
      toastId.current = toast.loading("Bridge submitted — tracking cross-chain delivery…", {
        action: { label: "Track", onClick: () => window.open(scan, "_blank") },
      });
    } else if (bridgeReceipt.isSuccess && bridgeReceipt.data?.status === "success") {
      toast.success("Source tx confirmed — funds are on the way", {
        id: toastId.current,
        description: "Delivery on the destination chain takes a few minutes.",
        action: { label: "Track", onClick: () => window.open(scan, "_blank") },
      });
      setBridgeHash(undefined);
      queryClient.invalidateQueries(); // refresh source-chain balance after the bridge tx
      // See SwapButton: a reverted tx still yields a receipt, so the status must be checked. On the
      // bridge path a false "funds are on the way" is worse — the user waits for a delivery that
      // was never dispatched.
    } else if (bridgeReceipt.isError || bridgeReceipt.data?.status === "reverted") {
      toast.error("Bridge tx failed", {
        id: toastId.current,
        description: "The source transaction reverted — nothing was bridged.",
        action: { label: "View", onClick: () => window.open(explorerTxUrl(fromChainId, bridgeHash), "_blank") },
      });
      setBridgeHash(undefined);
      queryClient.invalidateQueries(); // a revert still burned gas: refresh the native balance
    }
  }, [bridgeHash, fromChainId, bridgeReceipt.isLoading, bridgeReceipt.isSuccess, bridgeReceipt.isError, bridgeReceipt.data?.status]);

  // After an approval confirms, re-read the allowance so the button flips to "Bridge".
  useEffect(() => {
    if (approveReceipt.isSuccess) {
      allowanceQuery.refetch();
      setApproveHash(undefined);
      toast.success(`${tokenIn.symbol} approved`);
    }
  }, [approveReceipt.isSuccess]); // eslint-disable-line react-hooks/exhaustive-deps

  const allowance = allowanceQuery.data as bigint | undefined;
  const hasQuote = Boolean(request && quote);
  const insufficient =
    hasQuote && balance !== undefined && request ? balance.value < BigInt(request.amount_in) : false;
  const needsApproval =
    hasQuote && !nativeIn && allowance !== undefined && request
      ? allowance < BigInt(request.amount_in)
      : false;

  let label = "Bridge";
  let action: (() => void) | undefined;
  let disabled = false;

  if (!isConnected) {
    label = "Connect wallet";
    action = () => connectors[0] && connect({ connector: connectors[0] });
  } else if (connectedChainId !== fromChainId) {
    label = `Switch to ${chainName(fromChainId)}`;
    action = () => switchChain({ chainId: fromChainId });
  } else if (!request) {
    label = "Enter an amount";
    disabled = true;
  } else if (isQuoting) {
    label = "Finding route…";
    disabled = true;
  } else if (!quote) {
    label = "No route available";
    disabled = true;
  } else if (!trusted || routerMismatch) {
    label = "Unrecognized route";
    disabled = true;
  } else if (insufficient) {
    label = `Insufficient ${tokenIn.symbol}`;
    disabled = true;
  } else if (isApproving || isBridging || bridgeReceipt.isLoading || approveReceipt.isLoading) {
    label = bridgeReceipt.isLoading ? "Bridging…" : approveReceipt.isLoading ? "Approving…" : "Check wallet…";
    disabled = true;
  } else if (needsApproval) {
    label = `Approve ${tokenIn.symbol}`;
  }

  async function onClick() {
    if (!request || !quote) return;
    try {
      if (needsApproval) {
        setApproveHash(await approve(request, quote));
      } else {
        setBridgeHash(await bridge(request, quote));
      }
    } catch (e) {
      toast.error(humanizeSwapError(e));
    }
  }

  return (
    <Button
      size="lg"
      className="mt-4 w-full text-base"
      disabled={disabled}
      onClick={action ?? onClick}
    >
      {label}
    </Button>
  );
}
