import { useAccount, useBalance } from "wagmi";

/**
 * ERC-20 balance for the connected wallet. Returns undefined when disconnected.
 * All our tokens are ERC-20 (WETH included), so we always pass `token`.
 */
export function useTokenBalance(tokenAddress?: string) {
  const { address } = useAccount();
  const { data } = useBalance({
    address,
    token: tokenAddress as `0x${string}` | undefined,
    query: { enabled: Boolean(address && tokenAddress) },
  });
  return data; // { value: bigint, decimals, formatted, symbol } | undefined
}
