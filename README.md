# SC4053 Meta-DEX Aggregator

A **Meta-DEX Aggregator** dApp for SC4053 Blockchain Technology (AY2026-2027 S1).

An off-chain backend races an internal Tycho-based router (`fynd`) against external aggregator
APIs (OKX / 0x / Binance / LI.FI) **in parallel**, ranks the quotes by **net output**
(`amount_out − gas cost, denominated in the output token`), and returns the winning route. The
frontend then executes the swap through **our own on-chain router** (`AggregatorRouter`), which
forwards the winning provider's calldata under slippage, deadline, reentrancy, and access-control
guards.

> We do **not** build custom multi-hop / split-route logic on-chain. The backend selects the best
> provider and returns their `targetContract` + `calldata`; our router only settles it safely.

## How it works

```
User ─▶ Frontend ─▶ Backend /quote
                        │  race all providers in parallel (bounded by timeout)
                        ├─▶ fynd (internal, Tycho)
                        ├─▶ OKX API
                        ├─▶ 0x API
                        ├─▶ Binance API
                        └─▶ LI.FI API
                        │  rank by net_output = amount_out − gas_cost_in_token_out
                        ▼
                    winning payload {target, calldata, minOut, deadline}
User ◀── Frontend ◀─────┘
   │  executeSwap(...) via wallet
   ▼
AggregatorRouter ─▶ winning provider's contract ─▶ DEX pools ─▶ tokenOut back to user
```

Full design, component diagram, and a Mermaid sequence diagram are in
[`docs/architecture.md`](docs/architecture.md).

## Monorepo layout

| Path | Stack | Role |
| --- | --- | --- |
| `apps/frontend` | React + Vite + TypeScript + Wagmi/Viem | UI, wallet connection, tx execution |
| `apps/backend` | Python + FastAPI (managed by uv) | Parallel provider race + net-output solver |
| `packages/contracts` | Solidity + Foundry | `AggregatorRouter` + unit/fork tests |
| `docs/` | — | `architecture.md`, `BACKLOG.md`, `proj_req.md`, `fynd.md`, `tycho.md` |

The JS side (`apps/frontend`) is managed by **npm workspaces**. The Python backend and the Foundry
contracts are standalone projects inside the monorepo with their own toolchains.

## Prerequisites

- **Node.js 22** + npm 10 (`.nvmrc` pins 22)
- **uv** (backend) — `curl -LsSf https://astral.sh/uv/install.sh | sh`. uv manages the Python
  version itself (pinned to 3.11 in `apps/backend/.python-version`), so no separate Python install.
- **Foundry** (contracts) — `curl -L https://foundry.paradigm.xyz | bash && foundryup`

## Setup

```bash
cp .env.example .env          # fill in RPC_URL and provider API keys
npm install                   # installs frontend + root dev deps

# backend (uv fetches Python 3.11, creates .venv, installs deps from uv.lock)
cd apps/backend && uv sync && cd ../..

# contracts (forge-std + openzeppelin-contracts are git submodules)
git submodule update --init --recursive
```

> Cloning fresh? Use `git clone --recursive`, or run the submodule command above after cloning.

## Run

```bash
npm run dev              # frontend + backend together (concurrently)
npm run dev:frontend     # Vite dev server (http://localhost:5173)
npm run dev:backend      # FastAPI on http://localhost:8000 (uv run — no venv activation needed)
```

Interactive API docs (Swagger UI) are served at http://localhost:8000/docs when the backend runs.

## Test

```bash
npm run test:frontend    # vitest
npm run test:backend     # pytest (mocked providers)
npm run test:contracts   # forge test  (fork tests need RPC_URL)
npm test                 # all three
```

Run a single test:

```bash
cd apps/backend    && uv run pytest tests/test_solver.py::test_ranking_prefers_higher_net_not_gross
cd packages/contracts && forge test --match-test test_HappyPath
```

### Coverage

Each stack reports line coverage (target: >90%). Run everything and generate the HTML reports with
one command:

```bash
npm run coverage         # runs all three suites + writes HTML reports + coverage-summary.md
```

This writes one consolidated, shareable **`coverage-summary.md`** at the repo root — an overall
table (line % + test counts for all three stacks) **plus a per-file breakdown** for each stack:

| Stack | Line coverage | HTML report |
| --- | --- | --- |
| Backend (`app/`) | ~100% | `apps/backend/htmlcov/index.html` |
| Frontend (`src/`) | ~99% | `apps/frontend/coverage/index.html` |
| Contracts (`src/`) | ~100% | `packages/contracts/coverage/index.html` (needs `lcov`: `brew install lcov`) |

Open a browsable per-line report, e.g. `open apps/frontend/coverage/index.html`. All coverage output
is git-ignored.

To also capture the full run as a plain-text log (ANSI colors stripped):

```bash
npm run coverage 2>&1 | sed -E 's/\x1b\[[0-9;]*m//g' | tee coverage-report.txt
```

Per stack, if you want to run them individually:

```bash
# backend — terminal report + HTML in apps/backend/htmlcov/
cd apps/backend && uv run pytest --cov=app --cov-report=term-missing --cov-report=html

# frontend — terminal report + HTML in apps/frontend/coverage/
cd apps/frontend && npm run test:coverage

# contracts — production src only (fork tests skip without RPC_URL); add `--report lcov` + genhtml for HTML
cd packages/contracts && forge coverage \
  --no-match-path 'test/fork/*' --no-match-coverage '(script|mocks|test)/' --report summary
```

Latest: backend **100%**, `AggregatorRouter.sol` **100%**, frontend **~99%** lines. The frontend
denominator excludes wallet/wagmi-only glue (`WalletConnect`, `SwapButton`, `BridgeButton`,
`TokenSelect`, `ui/`) — see `vite.config.ts`.

## API

### `POST /quote`

Returns the best route across all providers, ranked by net output. Amounts are **integer strings in
the token's smallest unit** (wei-like) throughout — never floats.

**Request**

```json
{
  "token_in": "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2",
  "token_out": "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  "amount_in": "1000000000000000000",
  "slippage_bps": 50,
  "deadline_seconds": 600,
  "taker": "0xYourWalletAddress"
}
```

**Response**

```json
{
  "winner": {
    "provider": "okx",
    "amount_out": "2450120000",
    "gas_estimate": 180000,
    "gas_cost_in_token_out": "3600000",
    "net_output": "2446520000",
    "target_contract": "0x...",
    "call_data": "0x...",
    "value": "0",
    "allowance_target": "0x...",
    "price_impact_bps": 12
  },
  "expected_output": "2450120000",
  "minimum_output": "2437869400",
  "target_contract": "0x...",
  "call_data": "0x...",
  "value": "0",
  "deadline": 1730000600,
  "candidates": [ /* every provider that answered, best-first */ ]
}
```

The frontend passes `target_contract`, `call_data`, `value`, `minimum_output`, and `deadline`
straight into `AggregatorRouter.executeSwap`, which enforces `minimum_output` and `deadline`
on-chain.

### `GET /healthz`

Liveness probe → `{"status": "ok"}`.

## Environment variables

Copy `.env.example` to `.env` and fill in. Highlights:

| Variable | Used by | Purpose |
| --- | --- | --- |
| `RPC_URL` | backend, contracts | JSON-RPC endpoint (gas pricing, fork tests, deploy) |
| `FYND_BASE_URL` | backend | Internal fynd/Tycho router base URL (hosted API, or `http://localhost:3000` self-hosted) |
| `TYCHO_API_KEY` | backend | Fynd/Tycho API key (also accepted as `FYND_API_KEY`) |
| `OKX_API_KEY` / `OKX_API_SECRET` / `OKX_API_PASSPHRASE` | backend | OKX DEX API auth |
| `ZEROX_API_KEY` | backend | 0x Swap API v2 auth |
| `BINANCE_API_KEY` / `BINANCE_API_SECRET` / `BINANCE_VENDOR` | backend | Binance Web3 Wallet API auth (HMAC signing) |
| `LIFI_API_KEY` / `LIFI_INTEGRATOR` | backend | LI.FI API (works keyless; key raises rate limits) |
| `PROVIDER_TIMEOUT_MS` | backend | Per-provider race timeout |
| `AGGREGATOR_ROUTER_ADDRESS` / `VITE_AGGREGATOR_ROUTER_ADDRESS` | frontend | Deployed router address |
| `PRIVATE_KEY` | contracts | Deployer key for `script/Deploy.s.sol` (never commit a real key) |

## Status & roadmap

Scaffolding is complete and the engine + contract logic are tested (backend pytest, frontend
vitest, Foundry unit + mainnet-fork tests). Remaining work — real provider API auth, a gas oracle,
the frontend approval flow, and deployment — is tracked in [`docs/BACKLOG.md`](docs/BACKLOG.md)
(milestones M0–M5).

## Assignment note

This repo is graded together with an **AI Audit Report** (`docs/proj_req.md §2`). Log every bug /
vulnerability / fix in the **Problems & Vulnerability Log** in [`docs/BACKLOG.md`](docs/BACKLOG.md)
as you go — it feeds directly into that report.

## Team

<!-- Add group members here (2–3 students per team; see docs/proj_req.md §1). -->

- _Name_ — _role_
