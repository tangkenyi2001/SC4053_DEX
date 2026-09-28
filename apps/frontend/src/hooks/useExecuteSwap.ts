import { useWriteContract } from "wagmi";
import { isAddress } from "viem";
import { aggregatorRouterAbi } from "@/abi/aggregatorRouter";
import type { QuoteRequest, QuoteResponse } from "@/types/quote";

const RAW_ROUTER = import.meta.env.VITE_AGGREGATOR_ROUTER_ADDRESS as string | undefined;

/** The router address is only usable if it's a valid, non-zero address. */
export const ROUTER_ADDRESS =
  RAW_ROUTER && isAddress(RAW_ROUTER) ? (RAW_ROUTER as `0x${string}`) : undefined;
export const isRouterConfigured = Boolean(ROUTER_ADDRESS);

/**
 * Execute the winning swap through our AggregatorRouter. The router enforces `minimum_output`
 * and `deadline` on-chain, so a stale/adverse quote reverts rather than filling at a bad price.
 */
export function useExecuteSwap() {
  const { writeContractAsync, ...rest } = useWriteContract();

  async function execute(req: QuoteRequest, quote: QuoteResponse) {
    if (!ROUTER_ADDRESS) {
      // Guard: without a deployed router we'd otherwise send a tx to `undefined`.
      throw new Error("Router not configured (set VITE_AGGREGATOR_ROUTER_ADDRESS).");
    }
    const w = quote.winner;
    return writeContractAsync({
      address: ROUTER_ADDRESS,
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
