import { useAccount, useBalance } from "wagmi";

/**
 * ERC-20 balance for the connected wallet, on a specific chain (defaults to the connected chain).
 * Returns undefined when disconnected. All our tokens are ERC-20 (wrapped native included).
 */
export function useTokenBalance(tokenAddress?: string, chainId?: number) {
  const { address } = useAccount();
  const { data } = useBalance({
    address,
    token: tokenAddress as `0x${string}` | undefined,
    chainId,
    query: { enabled: Boolean(address && tokenAddress) },
  });
  return data; // { value: bigint, decimals, formatted, symbol } | undefined
}
