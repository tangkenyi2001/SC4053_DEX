import { useQuery } from "@tanstack/react-query";
import { fetchBridge } from "@/lib/api";
import type { BridgeRequest, BridgeResponse } from "@/types/quote";

/**
 * Poll the backend for the best cross-chain bridge route. Disabled until the request is complete
 * AND actually cross-chain (from != to). Bridge quotes go stale a bit slower than swap quotes.
 */
export function useBridgeQuote(req: BridgeRequest | null) {
  return useQuery<BridgeResponse>({
    queryKey: ["bridge", req],
    queryFn: () => fetchBridge(req as BridgeRequest),
    enabled: Boolean(
      req &&
        req.token_in &&
        req.token_out &&
        req.amount_in &&
        req.from_chain_id !== req.to_chain_id,
    ),
    refetchInterval: 15_000,
    staleTime: 12_000,
  });
}
