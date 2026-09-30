# Contracts — AggregatorRouter (Foundry)

Our on-chain settlement router: the smart-contract deliverable. It executes the winning provider's
pre-built calldata while enforcing input custody, a `minOut` slippage floor, a deadline, a
trusted-target allowlist, and reentrancy protection. It contains **no routing logic** — routing is
off-chain (see `docs/architecture.md`).

## Setup

```bash
# install Foundry once: curl -L https://foundry.paradigm.xyz | bash && foundryup
forge install OpenZeppelin/openzeppelin-contracts
forge install foundry-rs/forge-std
```

## Test

```bash
forge test -vvv                                   # unit tests (no RPC needed)
RPC_URL=https://... forge test --match-path 'test/fork/*' -vvv   # mainnet-fork execution
forge test --match-test test_HappyPath            # a single test
```

Fork tests read `RPC_URL` (and optional `FORK_BLOCK`) and **skip** if `RPC_URL` is unset.

## Deploy (per chain)

The router is deployed **once per chain**. `Deploy.s.sol` deploys `AggregatorRouter` and then
allowlists that chain's provider settlement + allowance contracts automatically — the set is chosen
by `block.chainid` from [`script/ApprovedTargets.sol`](script/ApprovedTargets.sol) (fynd / OKX / 0x
/ Binance / LI.FI same-chain, captured live from the backend). Bridges are **not** listed there:
they execute directly from the wallet, not through the router.

```bash
# Ethereum (1) / Arbitrum (42161) / Base (8453) / BSC (56) — same command, per chain RPC:
RPC_URL=https://<chain-rpc> PRIVATE_KEY=0x... \
  forge script script/Deploy.s.sol --rpc-url $RPC_URL --broadcast
```

After each deploy, record the address in the frontend env so the swap button can execute on that
chain: `VITE_ROUTER_<chainId>` (e.g. `VITE_ROUTER_8453=0x...`). Until then the UI correctly shows
"Router not configured" for that chain.

**Maintaining the allowlist:** provider settlement contracts can be upgraded/rotated. If a provider
starts returning a new `target`/`allowanceTarget`, add it to `ApprovedTargets.sol` and either
redeploy or call `setTargetApproval(newTarget, true)` on the live router (owner only).

## Security surface (for the AI Audit Report)

| Concern | Mitigation in `AggregatorRouter.sol` |
| --- | --- |
| Arbitrary `call` draining user approvals | Owner-managed `approvedTargets` allowlist for `target` **and** `allowanceTarget` |
| Reentrancy | `nonReentrant` on `executeSwap` |
| Slippage / provider lying about output | Output measured by balance delta, checked `>= minOut` |
| Stale transactions | `deadline` check |
| Standing approvals | `forceApprove(..., 0)` reset after each swap |
| Unspent input | Refunded to caller after the swap |
| Access control | `Ownable` admin, `Pausable` kill-switch, `rescue` for stray funds |

Record any findings/fixes in `docs/BACKLOG.md`'s Problems & Vulnerability Log.
