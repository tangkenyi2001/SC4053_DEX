import { useQuery } from "@tanstack/react-query";
import { fetchTokenList } from "@/lib/tokenlist";
import type { TokenInfo } from "@/lib/tokens";

/**
 * Per-chain token list (curated defaults + LI.FI list), cached for an hour since token lists
 * change rarely. Falls back to curated-only on network failure inside `fetchTokenList`.
 */
export function useTokenList(chainId: number) {
  return useQuery<TokenInfo[]>({
    queryKey: ["tokenlist", chainId],
    queryFn: () => fetchTokenList(chainId),
    staleTime: 1000 * 60 * 60,
    gcTime: 1000 * 60 * 60,
  });
}
