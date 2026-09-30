import { http, createConfig } from "wagmi";
import { mainnet, arbitrum, base, bsc } from "wagmi/chains";
import { injected } from "wagmi/connectors";

// Injected (MetaMask/Rabby) connector across the four supported chains. Keep this chain set in sync
// with lib/chains.ts SUPPORTED_CHAINS and the backend's DEFAULT_RPC_URLS.
export const wagmiConfig = createConfig({
  chains: [mainnet, arbitrum, base, bsc],
  connectors: [injected()],
  transports: {
    [mainnet.id]: http(),
    [arbitrum.id]: http(),
    [base.id]: http(),
    [bsc.id]: http(),
  },
});
