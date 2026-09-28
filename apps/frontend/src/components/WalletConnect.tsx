import { useAccount, useConnect, useDisconnect } from "wagmi";

export function WalletConnect() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  if (isConnected && address) {
    return (
      <div className="wallet">
        <span className="addr">
          {address.slice(0, 6)}…{address.slice(-4)}
        </span>
        <button onClick={() => disconnect()}>Disconnect</button>
      </div>
    );
  }

  const injected = connectors[0];
  return (
    <button disabled={!injected || isPending} onClick={() => injected && connect({ connector: injected })}>
      {isPending ? "Connecting…" : "Connect Wallet"}
    </button>
  );
}
