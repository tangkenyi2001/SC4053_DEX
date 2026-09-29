// Supported chains for multi-chain swap. Mirrors the backend's chain set
// (apps/backend/app/config.py DEFAULT_RPC_URLS / FYND_CHAIN_NAMES).

import { isAddress } from "viem";
import { mainnet, arbitrum, base, bsc } from "wagmi/chains";

export interface ChainInfo {
  id: number;
  name: string; // display name, e.g. "Ethereum"
  nativeSymbol: string; // gas token, e.g. "ETH" / "BNB"
  explorer: string; // block explorer base URL, no trailing slash
  color: string; // accent for the chain pill / badge
}

export const SUPPORTED_CHAINS: ChainInfo[] = [
  { id: mainnet.id, name: "Ethereum", nativeSymbol: "ETH", explorer: "https://etherscan.io", color: "#627eea" },
  { id: arbitrum.id, name: "Arbitrum", nativeSymbol: "ETH", explorer: "https://arbiscan.io", color: "#2d5cf6" },
  { id: base.id, name: "Base", nativeSymbol: "ETH", explorer: "https://basescan.org", color: "#0052ff" },
  { id: bsc.id, name: "BNB Chain", nativeSymbol: "BNB", explorer: "https://bscscan.com", color: "#f0b90b" },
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
