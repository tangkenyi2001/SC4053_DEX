import { erc20Abi } from "viem";
import { useSendTransaction, useWriteContract } from "wagmi";
import { isTrustedBridgeTarget } from "@/lib/chains";
import type { BridgeRequest, BridgeResponse } from "@/types/quote";

/**
 * Direct-wallet bridge execution. Unlike a swap, a bridge does NOT go through our AggregatorRouter
 * (a source-chain contract can't enforce a destination-chain minOut) — the user signs the bridge
 * provider's own tx, and the provider's contract enforces `min_amount_out`.
 *
 * Two steps: (1) approve the provider's spender for token_in, then (2) send the bridge tx. Guardrail:
 * we refuse to sign unless the target is a pinned, recognized bridge contract (re-adding, off-chain,
 * the safety the router's on-chain allowlist gave same-chain swaps).
 */
export function useExecuteBridge() {
  const { sendTransactionAsync, isPending: isBridging } = useSendTransaction();
  const { writeContractAsync, isPending: isApproving } = useWriteContract();

  async function approve(req: BridgeRequest, quote: BridgeResponse) {
    return writeContractAsync({
      abi: erc20Abi,
      address: req.token_in as `0x${string}`,
      functionName: "approve",
      args: [quote.allowance_target as `0x${string}`, BigInt(req.amount_in)],
      chainId: req.from_chain_id,
    });
  }

  async function bridge(req: BridgeRequest, quote: BridgeResponse) {
    if (!isTrustedBridgeTarget(quote.target_contract)) {
      throw new Error("Unrecognized bridge contract — refusing to sign.");
    }
    return sendTransactionAsync({
      to: quote.target_contract as `0x${string}`,
      data: quote.call_data as `0x${string}`,
      value: BigInt(quote.value),
      chainId: req.from_chain_id,
    });
  }

  return { approve, bridge, isApproving, isBridging };
}
