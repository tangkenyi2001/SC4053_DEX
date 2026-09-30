import { useWriteContract } from "wagmi";
import { aggregatorRouterAbi } from "@/abi/aggregatorRouter";
import { routerAddressFor } from "@/lib/chains";
import type { NormalizedQuote, QuoteRequest } from "@/types/quote";

/**
 * Execute a chosen swap route through our AggregatorRouter on the request's chain. The router
 * enforces `minOut` and `deadline` on-chain, so a stale/adverse quote reverts. The route is passed
 * explicitly (the winner, or a candidate the user picked) with its own target/calldata/spender, and
 * `minOut` is computed for that route so the on-chain floor matches what the user was shown.
 */
export function useExecuteSwap() {
  const { writeContractAsync, ...rest } = useWriteContract();

  async function execute(
    req: QuoteRequest,
    chosen: NormalizedQuote,
    minOut: bigint,
    deadline: number,
  ) {
    const router = routerAddressFor(req.chain_id);
    if (!router) {
      // Guard: without a deployed router for this chain we'd otherwise send a tx to `undefined`.
      throw new Error(`Router not configured for chain ${req.chain_id}.`);
    }
    const value = BigInt(chosen.value);
    return writeContractAsync({
      address: router,
      chainId: req.chain_id,
      abi: aggregatorRouterAbi,
      functionName: "executeSwap",
      value,
      args: [
        {
          tokenIn: req.token_in as `0x${string}`,
          amountIn: BigInt(req.amount_in),
          tokenOut: req.token_out as `0x${string}`,
          minOut,
          target: chosen.target_contract as `0x${string}`,
          allowanceTarget: chosen.allowance_target as `0x${string}`,
          callData: chosen.call_data as `0x${string}`,
          value,
          deadline: BigInt(deadline),
        },
      ],
    });
  }

  return { execute, ...rest };
}
