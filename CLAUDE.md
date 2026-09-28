# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

SC4053 group project (graded with an **AI Audit Report** — see below). A **Meta-DEX Aggregator**:
an off-chain engine races quote providers, ranks by net output, and returns the winning route for
the user to execute through our own on-chain router.

## The one architectural rule

**Routing is off-chain; the contract only settles.** The backend selects the best provider
(fynd / OKX / 1inch) and returns *that provider's* `targetContract` + pre-built `calldata`. We do
**not** write custom multi-hop / split-route logic on-chain. `AggregatorRouter` only takes custody,
forwards the calldata to an **allowlisted** target, and enforces `minOut` / `deadline` / reentrancy
guards. Do not add routing/pathfinding to the contract.

Ranking is always by **net output**, never gross: `net = amount_out − gas_cost_in_token_out`, both
in the output token's smallest units.

## Polyglot monorepo

| Path | Stack | Managed by |
| --- | --- | --- |
| `apps/frontend` | React + Vite + TS + Wagmi/Viem | npm workspaces |
| `apps/backend` | Python 3.11 + FastAPI | uv (not an npm workspace) |
| `packages/contracts` | Solidity + Foundry | forge (not an npm workspace) |

npm workspaces only cover the frontend; backend and contracts are standalone toolchains.

## Commands

From the repo root (orchestration lives in root `package.json`):

```bash
npm install                 # frontend + root dev deps
npm run dev                 # frontend + backend together
npm run dev:frontend        # Vite on :5173
npm run dev:backend         # uvicorn on :8000 (needs backend venv active)
npm run test                # frontend + backend + contracts
```

Per stack:

```bash
# backend  (cd apps/backend; uv sync once to set up .venv)
uv run pytest
uv run pytest tests/test_solver.py::test_ranking_prefers_higher_net_not_gross   # single test

# contracts  (cd packages/contracts; needs foundryup)
forge test -vvv
forge test --match-test test_HappyPath                                    # single test
RPC_URL=https://... forge test --match-path 'test/fork/*' -vvv            # fork tests

# frontend  (cd apps/frontend)
npm run test        # vitest
npm run lint        # tsc --noEmit
```

Fork tests **skip** when `RPC_URL` is unset. `forge`, `pnpm`, and `gh` are not assumed installed.

## Conventions that matter

- **Amounts are integer strings in smallest units everywhere** (JSON, Pydantic, viem `BigInt`).
  Never use floats for token amounts — precision loss is a real bug here. Keep
  `apps/backend/app/models.py` and `apps/frontend/src/types/quote.ts` in sync by hand (Python
  backend, TS frontend — no shared package).
- **Provider adapters** (`apps/backend/app/providers/`): subclass `Provider`, normalize to
  `NormalizedQuote`, register in `build_providers`. Do **not** add a timeout or swallow errors in
  an adapter — the solver (`app/solver.py`) owns timeout and fallback so the race stays bounded.
- **Router safety**: any new external-call path in `AggregatorRouter.sol` must keep the target
  allowlist, `nonReentrant`, balance-delta `minOut` check, and approval reset. New provider
  settlement contracts must be added via `setTargetApproval`, not hardcoded.

## AI Audit Report obligation

This repo is graded together with an AI Audit Report (`docs/proj_req.md §2`). When you find or fix
a bug/vulnerability, **log it in `docs/BACKLOG.md`'s Problems & Vulnerability Log** using the five
required columns (issue / why AI erred / why it's problematic / fix / evidence). That table is the
source for report §5.
