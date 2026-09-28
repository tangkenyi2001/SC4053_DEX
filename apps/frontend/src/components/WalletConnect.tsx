import { useAccount, useConnect, useDisconnect } from "wagmi";
import { Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TokenBadge } from "@/components/TokenBadge";

export function WalletConnect() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  if (isConnected && address) {
    return (
      <div className="flex items-center gap-2 rounded-full border border-border bg-card py-1 pl-1 pr-2">
        <TokenBadge address={address} symbol={address} size={26} />
        <span className="tabular text-sm">
          {address.slice(0, 6)}…{address.slice(-4)}
        </span>
        <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => disconnect()}>
          Disconnect
        </Button>
      </div>
    );
  }

  const injected = connectors[0];
  return (
    <Button disabled={!injected || isPending} onClick={() => injected && connect({ connector: injected })}>
      <Wallet className="size-4" />
      {isPending ? `Check ${injected?.name ?? "your wallet"}…` : "Connect Wallet"}
    </Button>
  );
}
