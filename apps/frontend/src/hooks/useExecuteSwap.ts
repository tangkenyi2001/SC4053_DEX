import { useWriteContract } from "wagmi";
import { aggregatorRouterAbi } from "@/abi/aggregatorRouter";
import { routerAddressFor } from "@/lib/chains";
import type { QuoteRequest, QuoteResponse } from "@/types/quote";

/**
 * Execute the winning swap through our AggregatorRouter on the request's chain. The router enforces
 * `minimum_output` and `deadline` on-chain, so a stale/adverse quote reverts rather than filling at
 * a bad price. The router address is resolved per chain (routers are deployed per chain).
 */
export function useExecuteSwap() {
  const { writeContractAsync, ...rest } = useWriteContract();

  async function execute(req: QuoteRequest, quote: QuoteResponse) {
    const router = routerAddressFor(req.chain_id);
    if (!router) {
      // Guard: without a deployed router for this chain we'd otherwise send a tx to `undefined`.
      throw new Error(`Router not configured for chain ${req.chain_id}.`);
    }
    const w = quote.winner;
    return writeContractAsync({
      address: router,
      chainId: req.chain_id,
      abi: aggregatorRouterAbi,
      functionName: "executeSwap",
      value: BigInt(quote.value),
      args: [
        {
          tokenIn: req.token_in as `0x${string}`,
          amountIn: BigInt(req.amount_in),
          tokenOut: req.token_out as `0x${string}`,
          minOut: BigInt(quote.minimum_output),
          target: quote.target_contract as `0x${string}`,
          allowanceTarget: w.allowance_target as `0x${string}`,
          callData: quote.call_data as `0x${string}`,
          value: BigInt(quote.value),
          deadline: BigInt(quote.deadline),
        },
      ],
    });
  }

  return { execute, ...rest };
}
