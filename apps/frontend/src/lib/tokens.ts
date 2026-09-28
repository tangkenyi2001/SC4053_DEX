// Minimal token registry. Replace with a real token list / search when the
// backend exposes one (BACKLOG M3). Colors drive the monogram badges in the UI
// so we avoid loading remote logo images (CSP / offline friendly).

// Logos bundled locally (src/assets/tokens) — pinned, offline, no runtime CDN
// dependency. Vite resolves each import to a hashed asset URL at build time.
// Sourced once from the Trust Wallet asset repo. For an arbitrary future token
// list, use that list's own logoURI (CDN) with the monogram as a fallback.
import wethLogo from "@/assets/tokens/weth.png";
import usdcLogo from "@/assets/tokens/usdc.png";
import daiLogo from "@/assets/tokens/dai.png";
import usdtLogo from "@/assets/tokens/usdt.png";

export interface TokenInfo {
  symbol: string;
  name: string;
  address: string;
  decimals: number;
  color: string; // badge background (fallback / logo backdrop)
  logoURI?: string; // token logo; falls back to a colored monogram if missing/failing
}

export const COMMON_TOKENS: TokenInfo[] = [
  {
    symbol: "WETH",
    name: "Wrapped Ether",
    address: "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
    decimals: 18,
    color: "#627eea",
    logoURI: wethLogo,
  },
  {
    symbol: "USDC",
    name: "USD Coin",
    address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    decimals: 6,
    color: "#2775ca",
    logoURI: usdcLogo,
  },
  {
    symbol: "DAI",
    name: "Dai Stablecoin",
    address: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    decimals: 18,
    color: "#f5ac37",
    logoURI: daiLogo,
  },
  {
    symbol: "USDT",
    name: "Tether USD",
    address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    decimals: 6,
    color: "#26a17b",
    logoURI: usdtLogo,
  },
];

const byAddress = new Map(COMMON_TOKENS.map((t) => [t.address.toLowerCase(), t]));

/** Look up token metadata by address; falls back to a truncated-address stub. */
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
