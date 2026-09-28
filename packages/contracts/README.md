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

## Deploy

```bash
RPC_URL=https://... PRIVATE_KEY=0x... forge script script/Deploy.s.sol --rpc-url $RPC_URL --broadcast
# then setTargetApproval() for each provider settlement + allowance contract
```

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
