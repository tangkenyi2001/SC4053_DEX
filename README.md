# AlphaForce Aggregator — Meta-DEX Aggregator

**Group: AlphaForce** · SC4053 Blockchain Technology, AY2026–2027 Semester 1
Nanyang Technological University, College of Computing and Data Science

| Team member | Matriculation |
| --- | --- |
| Jonathan Chow Yan Wai | U2220548K |
| Tang Ken Yi | U2222309K |
| Lionel Owen Wijaya | U2320502B |

A **Meta-DEX Aggregator** dApp. An off-chain backend races an internal Tycho-based router
(`fynd`, branded *AlphaForce* in the UI) against external aggregator APIs (OKX / 0x / Binance /
LI.FI) **in parallel**, ranks the quotes by **net output**
(`amount_out − gas cost, denominated in the output token`), and returns the winning route. The
frontend then executes the swap through **our own on-chain router** (`AggregatorRouter`), which
forwards the winning provider's calldata under slippage, deadline, reentrancy, and access-control
guards.

> We do **not** build custom multi-hop / split-route logic on-chain. The backend selects the best
> provider and returns their `targetContract` + `calldata`; our router only settles it safely.

The accompanying **AI Audit Report** lives in [`aireport/`](aireport) (LaTeX source; built PDF at
`aireport/main.pdf`). Its §5 Problems & Vulnerability Log is backed by the full working log in
[`docs/BACKLOG.md`](docs/BACKLOG.md).

## How it works

```
User ─▶ Frontend ─▶ Backend /quote
                        │  race all providers in parallel (bounded by timeout)
                        ├─▶ fynd / AlphaForce (internal, Tycho)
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

## Deployed contracts

`AggregatorRouter` is live on all four supported chains. These addresses are pre-filled in
`.env.example`, so the app is runnable as shipped.

| Chain | Chain ID | `AggregatorRouter` |
| --- | --- | --- |
| Ethereum | 1 | `0xfb589513640bfD15E5ED5AB01c2759A53cBd1BF1` |
| Arbitrum One | 42161 | `0xFb4Cdba96de481f816615bdB91B922E9b3b92Ac4` |
| Base | 8453 | `0xfb589513640bfD15E5ED5AB01c2759A53cBd1BF1` |
| BNB Smart Chain | 56 | `0xfb589513640bfD15E5ED5AB01c2759A53cBd1BF1` |

Ethereum, Base and BSC share one address because all three were deployed from the same account at
the same nonce, which yields an identical `CREATE` address.

## Monorepo layout

| Path | Stack | Role |
| --- | --- | --- |
| `apps/frontend` | React + Vite + TypeScript + Wagmi/Viem | UI, wallet connection, tx execution |
| `apps/backend` | Python + FastAPI (managed by uv) | Parallel provider race + net-output solver |
| `packages/contracts` | Solidity + Foundry | `AggregatorRouter` + unit/fork tests |
| `scripts/` | Bash | `coverage.sh` (all three stacks), `e2e_swap.sh` (live smoke test) |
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
git submodule update --init --recursive  # contract deps (skip if you cloned with --recursive)
cp .env.example .env          # router addresses are pre-filled; add RPC_URL + provider API keys
npm install                   # installs frontend + root dev deps
cd apps/backend && uv sync && cd ../..   # creates .venv from uv.lock
```

Contract dependencies are git submodules pinned to releases — `forge-std` **v1.9.4** and
`openzeppelin-contracts` **v5.1.0**. Cloning fresh? Use `git clone --recursive`, or run the
submodule command above; `forge build` fails without them.

Provider API keys are not included. Without them the backend still starts and the UI still runs,
but those providers return no quotes; LI.FI works keyless. See the table under
[Environment variables](#environment-variables).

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

Verified on a clean checkout of `main`:

| Stack | Command | Result |
| --- | --- | --- |
| Backend | `uv run pytest` | **106 passed** |
| Contracts | `forge test` | **58 passed**, 1 fork test skipped without `RPC_URL` |
| Frontend | `vitest run` | **133 passed** (21 files) |
| Frontend types | `tsc --noEmit` | clean |

Fork tests skip by design when `RPC_URL` is unset. To run them:

```bash
cd packages/contracts && RPC_URL=https://ethereum-rpc.publicnode.com forge test --match-path 'test/fork/*' -vvv
```

Run a single test:

```bash
cd apps/backend       && uv run pytest tests/test_solver.py::test_ranking_prefers_higher_net_not_gross
cd packages/contracts && forge test --match-test test_HappyPath
```

Line/branch coverage across all three stacks:

```bash
./scripts/coverage.sh
```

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
  "deadline_seconds": 1800,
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
  "deadline": 1730001800,
  "candidates": [ /* every provider that answered, best-first */ ]
}
```

The frontend passes `target_contract`, `call_data`, `value`, `minimum_output`, and `deadline`
straight into `AggregatorRouter.executeSwap`, which enforces `minimum_output` and `deadline`
on-chain.

Native assets use the EIP-7528 sentinel `0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE` for
`token_in` / `token_out`.

### `POST /bridge`

Same shape for cross-chain transfers (adds `from_chain_id` / `to_chain_id`), settled through
`AggregatorRouter.executeBridge` when a router is deployed on the source chain, otherwise direct to
the bridge contract.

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
| `LIFI_DENY_BRIDGES` | backend | Comma-separated bridges to exclude (empty = allow all) |
| `PROVIDER_TIMEOUT_MS` | backend | Per-provider race timeout |
| `ROUTER_<chainId>` | backend | Deployed router per chain (pre-filled) |
| `VITE_ROUTER_<chainId>` | frontend | Deployed router per chain (pre-filled) |
| `PRIVATE_KEY` | contracts | Deployer key for `script/Deploy.s.sol` (never commit a real key) |

## Security posture

`AggregatorRouter` executes **provider-supplied calldata**, so its guards are the core of the
threat model:

- **Target allowlist** — only owner-approved settlement contracts can be called
  (`setTargetApproval`; never hardcoded).
- **Balance-delta `minOut`** — output is measured as an actual balance change, so fee-on-transfer
  and partial fills cannot under-deliver silently.
- **`nonReentrant`** + **`whenNotPaused`** on every external-call path.
- **`Ownable2Step`** — two-step ownership handover.
- **Approval reset** after each settlement; `target`/`allowanceTarget` may never equal `tokenIn`.
- **Bounded returndata copy** (256 bytes) against returndata-bomb griefing.
- **Native refunds** — unforwarded `msg.value` and provider ETH refunds are returned to the caller.

Known residual limitation: `executeBridge` cannot enforce a destination-chain `minOut`, because the
source chain cannot observe the destination settlement. This is documented in the audit report.

## Documentation

- [`aireport/`](aireport) — the AI Audit Report (LaTeX source; built PDF at `aireport/main.pdf`)
- [`docs/architecture.md`](docs/architecture.md) — design, component and sequence diagrams
- [`docs/BACKLOG.md`](docs/BACKLOG.md) — milestones and the full Problems & Vulnerability Log
- [`docs/fynd.md`](docs/fynd.md), [`docs/tycho.md`](docs/tycho.md) — internal router / Tycho notes
- [`docs/proj_req.md`](docs/proj_req.md) — assignment requirements
