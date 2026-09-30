/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BACKEND_URL: string;
  readonly VITE_CHAIN_ID: string;
  // Deployed AggregatorRouter per chain. VITE_AGGREGATOR_ROUTER_ADDRESS is the default-chain
  // (chain 1) address, kept for back-compat; VITE_ROUTER_<chainId> adds the others.
  readonly VITE_AGGREGATOR_ROUTER_ADDRESS: string;
  readonly VITE_ROUTER_1?: string;
  readonly VITE_ROUTER_42161?: string;
  readonly VITE_ROUTER_8453?: string;
  readonly VITE_ROUTER_56?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
