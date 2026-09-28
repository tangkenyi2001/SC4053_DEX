import { useQuery } from "@tanstack/react-query";
import { fetchQuote } from "../lib/api";
import type { QuoteRequest, QuoteResponse } from "../types/quote";

/**
 * Poll the backend for the best quote. Disabled until the request is complete.
 * Quotes go stale quickly, so we refetch on an interval while enabled.
 */
export function useQuote(req: QuoteRequest | null) {
  return useQuery<QuoteResponse>({
    queryKey: ["quote", req],
    queryFn: () => fetchQuote(req as QuoteRequest),
    enabled: Boolean(req && req.token_in && req.token_out && req.amount_in),
    refetchInterval: 10_000,
    staleTime: 8_000,
  });
}
