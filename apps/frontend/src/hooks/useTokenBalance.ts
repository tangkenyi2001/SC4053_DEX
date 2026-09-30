import { useAccount, useBalance } from "wagmi";
import { isNativeToken } from "@/lib/tokens";

/**
 * Token balance for the connected wallet, on a specific chain (defaults to the connected chain).
 * Handles the native asset (ETH/BNB) — no `token` arg — as well as ERC-20s. Undefined when
 * disconnected.
 */
export function useTokenBalance(tokenAddress?: string, chainId?: number) {
  const { address } = useAccount();
  const { data } = useBalance({
    address,
    token: isNativeToken(tokenAddress) ? undefined : (tokenAddress as `0x${string}` | undefined),
    chainId,
    query: { enabled: Boolean(address && tokenAddress) },
  });
  return data; // { value: bigint, decimals, formatted, symbol } | undefined
}
