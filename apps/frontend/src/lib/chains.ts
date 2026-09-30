// Supported chains for multi-chain swap. Mirrors the backend's chain set
// (apps/backend/app/config.py DEFAULT_RPC_URLS / FYND_CHAIN_NAMES).

import { isAddress } from "viem";
import { mainnet, arbitrum, base, bsc } from "wagmi/chains";

export interface ChainInfo {
  id: number;
  name: string; // display name, e.g. "Ethereum"
  nativeSymbol: string; // gas token, e.g. "ETH" / "BNB"
  explorer: string; // block explorer base URL, no trailing slash
  color: string; // accent / fallback for the chain pill / badge
  logoURI: string; // chain icon (falls back to the color dot if it fails to load)
}

const CHAIN_ICON = "https://raw.githubusercontent.com/lifinance/types/main/src/assets/icons/chains";

export const SUPPORTED_CHAINS: ChainInfo[] = [
  { id: mainnet.id, name: "Ethereum", nativeSymbol: "ETH", explorer: "https://etherscan.io", color: "#627eea", logoURI: `${CHAIN_ICON}/ethereum.svg` },
  { id: arbitrum.id, name: "Arbitrum", nativeSymbol: "ETH", explorer: "https://arbiscan.io", color: "#2d5cf6", logoURI: `${CHAIN_ICON}/arbitrum.svg` },
  { id: base.id, name: "Base", nativeSymbol: "ETH", explorer: "https://basescan.org", color: "#0052ff", logoURI: `${CHAIN_ICON}/base.svg` },
  { id: bsc.id, name: "BNB Chain", nativeSymbol: "BNB", explorer: "https://bscscan.com", color: "#f0b90b", logoURI: `${CHAIN_ICON}/bsc.svg` },
];

export const CHAINS_BY_ID: Record<number, ChainInfo> = Object.fromEntries(
  SUPPORTED_CHAINS.map((c) => [c.id, c]),
);

/** Default chain from env (VITE_CHAIN_ID), falling back to Ethereum. */
export const DEFAULT_CHAIN_ID =
  Number(import.meta.env.VITE_CHAIN_ID) || mainnet.id;

export function chainById(id: number): ChainInfo | undefined {
  return CHAINS_BY_ID[id];
}

export function chainName(id: number): string {
  return CHAINS_BY_ID[id]?.name ?? `Chain ${id}`;
}

/** Block-explorer transaction URL for a chain (defaults to Etherscan). */
export function explorerTxUrl(chainId: number, hash: string): string {
  const explorer = CHAINS_BY_ID[chainId]?.explorer ?? "https://etherscan.io";
  return `${explorer}/tx/${hash}`;
}

// Per-chain deployed AggregatorRouter, read from env. Kept as a map so each chain has its own
// deployment (a single global address would bind swap calldata to the wrong router off mainnet).
const RAW_ROUTERS: Record<number, string | undefined> = {
  [mainnet.id]:
    import.meta.env.VITE_ROUTER_1 ?? import.meta.env.VITE_AGGREGATOR_ROUTER_ADDRESS,
  [arbitrum.id]: import.meta.env.VITE_ROUTER_42161,
  [base.id]: import.meta.env.VITE_ROUTER_8453,
  [bsc.id]: import.meta.env.VITE_ROUTER_56,
};

/** Deployed router for a chain, or undefined if none is configured / it's not a valid address. */
export function routerAddressFor(chainId: number): `0x${string}` | undefined {
  const raw = RAW_ROUTERS[chainId];
  return raw && isAddress(raw) ? (raw as `0x${string}`) : undefined;
}

// Bridges execute directly against the provider's own contract (no router), so we lose the router's
// on-chain target allowlist. We re-add it off-chain: only sign a bridge tx whose target is a pinned,
// known contract. LI.FI's diamond is deployed at the same address on every chain (deterministic).
export const LIFI_DIAMOND = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE";

/** Whether a bridge tx target is a recognized, trusted contract we're willing to sign against. */
export function isTrustedBridgeTarget(address?: string): boolean {
  return Boolean(address) && address!.toLowerCase() === LIFI_DIAMOND.toLowerCase();
}

/** LI.FI cross-chain status page for a source tx (tracks the destination leg). */
export function lifiScanUrl(hash: string): string {
  return `https://scan.li.fi/tx/${hash}`;
}
