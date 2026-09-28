/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_BACKEND_URL: string;
  readonly VITE_CHAIN_ID: string;
  readonly VITE_AGGREGATOR_ROUTER_ADDRESS: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
