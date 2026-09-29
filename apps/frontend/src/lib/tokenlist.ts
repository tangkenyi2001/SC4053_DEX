// Wide per-chain token list from LI.FI (keyless, covers all four chains), merged with our curated
// defaults. This is what makes the picker feel like a real aggregator — thousands of tokens per
// chain — while the curated set stays first and any missing token can still be pasted by address.

import { colorFor, tokensForChain, type TokenInfo } from "@/lib/tokens";

interface LifiToken {
  address: string;
  symbol: string;
  name?: string;
  decimals: number;
  logoURI?: string;
}

const LIFI_TOKENS_URL = "https://li.quest/v1/tokens";

/** Curated defaults first, then the LI.FI list (deduped by address). Falls back to curated-only
 *  if the list can't be fetched — the paste-an-address path still covers any token. */
export async function fetchTokenList(chainId: number): Promise<TokenInfo[]> {
  const curated = tokensForChain(chainId);
  const seen = new Set(curated.map((t) => t.address.toLowerCase()));

  try {
    const res = await fetch(`${LIFI_TOKENS_URL}?chains=${chainId}`);
    if (!res.ok) return curated;
    const data = await res.json();
    const list: LifiToken[] = data?.tokens?.[chainId] ?? [];
    const remote = list
      .filter((t) => t.address && Number.isInteger(t.decimals) && !seen.has(t.address.toLowerCase()))
      .map<TokenInfo>((t) => ({
        symbol: t.symbol,
        name: t.name ?? t.symbol,
        address: t.address,
        decimals: t.decimals,
        chainId,
        color: colorFor(t.address),
        logoURI: t.logoURI,
      }));
    return [...curated, ...remote];
  } catch {
    return curated;
  }
}
