// Per-chain token registry. Curated defaults per chain (wrapped native + major stables); the full
// searchable list comes from the LI.FI token list at runtime (see hooks/useTokenList.ts), and any
// ERC-20 can be added by pasting its address (resolved on-chain in TokenSelect). Colors drive the
// monogram badges so we avoid loading remote logo images for the curated set.

// Logos bundled locally (src/assets/tokens) — pinned, offline, no runtime CDN dependency. Reused by
// symbol across chains (WETH on every chain shares the WETH mark, etc.).
import wethLogo from "@/assets/tokens/weth.png";
import usdcLogo from "@/assets/tokens/usdc.png";
import daiLogo from "@/assets/tokens/dai.png";
import usdtLogo from "@/assets/tokens/usdt.png";
import { mainnet, arbitrum, base, bsc } from "wagmi/chains";

export interface TokenInfo {
  symbol: string;
  name: string;
  address: string;
  decimals: number;
  chainId: number;
  color: string; // badge background (fallback / logo backdrop)
  logoURI?: string; // token logo; falls back to a colored monogram if missing/failing
}

const C = { weth: "#627eea", usdc: "#2775ca", dai: "#f5ac37", usdt: "#26a17b", wbnb: "#f0b90b" };

// EIP-7528 native-asset sentinel — matches AggregatorRouter.NATIVE and the aggregator APIs. A token
// with this address is native ETH/BNB: no ERC-20 approve, sent as msg.value.
export const NATIVE_ADDRESS = "0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE";

/** True if the address is the native-asset sentinel (ETH / BNB). */
export function isNativeToken(address?: string): boolean {
  return !!address && address.toLowerCase() === NATIVE_ADDRESS.toLowerCase();
}

function native(chainId: number, symbol: string): TokenInfo {
  return {
    symbol, name: symbol, address: NATIVE_ADDRESS, decimals: 18, chainId,
    color: symbol === "BNB" ? C.wbnb : C.weth,
    logoURI: symbol === "BNB" ? undefined : wethLogo,
  };
}

export const TOKENS_BY_CHAIN: Record<number, TokenInfo[]> = {
  [mainnet.id]: [
    native(mainnet.id, "ETH"),
    { symbol: "WETH", name: "Wrapped Ether", address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2", decimals: 18, chainId: mainnet.id, color: C.weth, logoURI: wethLogo },
    { symbol: "USDC", name: "USD Coin", address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", decimals: 6, chainId: mainnet.id, color: C.usdc, logoURI: usdcLogo },
    { symbol: "DAI", name: "Dai Stablecoin", address: "0x6B175474E89094C44Da98b954EedeAC495271d0F", decimals: 18, chainId: mainnet.id, color: C.dai, logoURI: daiLogo },
    { symbol: "USDT", name: "Tether USD", address: "0xdAC17F958D2ee523a2206206994597C13D831ec7", decimals: 6, chainId: mainnet.id, color: C.usdt, logoURI: usdtLogo },
  ],
  [arbitrum.id]: [
    native(arbitrum.id, "ETH"),
    { symbol: "WETH", name: "Wrapped Ether", address: "0x82aF49447D8a07e3bd95BD0d56f35241523fBab1", decimals: 18, chainId: arbitrum.id, color: C.weth, logoURI: wethLogo },
    { symbol: "USDC", name: "USD Coin", address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", decimals: 6, chainId: arbitrum.id, color: C.usdc, logoURI: usdcLogo },
    { symbol: "USDT", name: "Tether USD", address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9", decimals: 6, chainId: arbitrum.id, color: C.usdt, logoURI: usdtLogo },
    { symbol: "DAI", name: "Dai Stablecoin", address: "0xDA10009cBd5D07dd0CeCc66161FC93D7c9000da1", decimals: 18, chainId: arbitrum.id, color: C.dai, logoURI: daiLogo },
  ],
  [base.id]: [
    native(base.id, "ETH"),
    { symbol: "WETH", name: "Wrapped Ether", address: "0x4200000000000000000000000000000000000006", decimals: 18, chainId: base.id, color: C.weth, logoURI: wethLogo },
    { symbol: "USDC", name: "USD Coin", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, chainId: base.id, color: C.usdc, logoURI: usdcLogo },
    { symbol: "DAI", name: "Dai Stablecoin", address: "0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb", decimals: 18, chainId: base.id, color: C.dai, logoURI: daiLogo },
  ],
  [bsc.id]: [
    // BSC stables are 18 decimals (not 6) — precision matters, keep these exact.
    native(bsc.id, "BNB"),
    { symbol: "WBNB", name: "Wrapped BNB", address: "0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c", decimals: 18, chainId: bsc.id, color: C.wbnb, logoURI: wethLogo },
    { symbol: "USDT", name: "Tether USD", address: "0x55d398326f99059fF775485246999027B3197955", decimals: 18, chainId: bsc.id, color: C.usdt, logoURI: usdtLogo },
    { symbol: "USDC", name: "USD Coin", address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d", decimals: 18, chainId: bsc.id, color: C.usdc, logoURI: usdcLogo },
  ],
};

/** Curated token list for a chain (empty for an unknown chain). */
export function tokensForChain(chainId: number): TokenInfo[] {
  return TOKENS_BY_CHAIN[chainId] ?? [];
}

/** Default from/to pair for a chain (native asset -> USDC). */
export function defaultPair(chainId: number): [TokenInfo, TokenInfo] {
  const list = tokensForChain(chainId);
  const stable = list.find((t) => t.symbol === "USDC") ?? list.find((t) => t.symbol === "USDT") ?? list[1];
  return [list[0], stable];
}

/** Curated token on a chain by symbol (e.g. the same stable across chains for a bridge default). */
export function tokenBySymbol(chainId: number, symbol: string): TokenInfo | undefined {
  return tokensForChain(chainId).find((t) => t.symbol === symbol);
}

/** A sensible bridge default token for a chain (USDC if present, else the first stable). */
export function defaultBridgeToken(chainId: number): TokenInfo {
  const list = tokensForChain(chainId);
  return list.find((t) => t.symbol === "USDC") ?? list.find((t) => t.symbol === "USDT") ?? list[1] ?? list[0];
}

// Back-compat alias (mainnet list). Prefer tokensForChain / useTokenList.
export const COMMON_TOKENS = TOKENS_BY_CHAIN[mainnet.id];

// All curated tokens across chains, for global address-based display lookups (symbol/logo/color).
const ALL_TOKENS = Object.values(TOKENS_BY_CHAIN).flat();
const byAddress = new Map(ALL_TOKENS.map((t) => [t.address.toLowerCase(), t]));

/** Look up curated token metadata by address (across all chains). */
export function tokenByAddress(address?: string): TokenInfo | undefined {
  if (!address) return undefined;
  return byAddress.get(address.toLowerCase());
}

/** Best-effort display symbol for an address (registry first, then hop-supplied). */
export function symbolFor(address?: string, fallback?: string): string {
  const t = tokenByAddress(address);
  if (t) return t.symbol;
  if (fallback) return fallback;
  if (!address) return "?";
  return `${address.slice(0, 4)}…${address.slice(-2)}`;
}

/** Token logo URL if known, else undefined (callers fall back to a monogram). */
export function logoFor(address?: string): string | undefined {
  return tokenByAddress(address)?.logoURI;
}

/** Deterministic color for a token address (registry color, else hashed hue). */
export function colorFor(address?: string): string {
  const t = tokenByAddress(address);
  if (t) return t.color;
  let h = 0;
  for (const ch of address ?? "?") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 65% 55%)`;
}
