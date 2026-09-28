# Architecture — SC4053 Meta-DEX Aggregator

## 1. Overview

A **Meta-DEX Aggregator**: instead of building on-chain routing, we run an **off-chain engine**
that races several quote sources in parallel, ranks them by **net output** (output minus gas), and
returns the winning route. The user executes that route through **our own on-chain router**
(`AggregatorRouter`), which forwards the provider's pre-built calldata under strict safety guards.

**Core constraint:** we do *not* implement custom multi-hop / split-route logic on-chain. The
backend picks the best provider (fynd / OKX / 1inch / …) and hands back that provider's
`targetContract` + `calldata`; our router only takes custody, executes the calldata, and enforces
slippage / deadline / target guards. This keeps the on-chain surface small and auditable while
routing quality comes from competition between providers.

## 2. Components

```mermaid
graph TD
  subgraph Client
    UI["Frontend<br/>React + Vite + Wagmi/Viem"]
    Wallet["Browser Wallet<br/>(MetaMask / Rabby)"]
  end

  subgraph OffChain["Off-Chain Backend (FastAPI)"]
    API["/quote endpoint/"]
    Solver["Parallel Solver<br/>race + timeout/fallback"]
    Ranker["Net-Output Ranker<br/>amount_out − gas"]
    Payload["Payload Constructor<br/>minOut, deadline"]
    subgraph Providers["Provider Adapters"]
      Fynd["fynd (internal, Tycho)"]
      Okx["OKX API"]
      OneInch["1inch API"]
    end
  end

  subgraph OnChain["Ethereum"]
    Router["AggregatorRouter<br/>(our contract)"]
    Target["Winning provider's<br/>settlement contract"]
    Pools["DEX pools / liquidity"]
  end

  UI -->|POST /quote| API
  API --> Solver
  Solver --> Fynd & Okx & OneInch
  Fynd & Okx & OneInch --> Ranker
  Ranker --> Payload --> API
  API -->|winning payload| UI
  UI -->|executeSwap tx| Wallet
  Wallet --> Router
  Router -->|forward calldata| Target
  Target --> Pools
  Router -->|tokenOut| Wallet
```

| Component | Responsibility |
| --- | --- |
| **Frontend** (`apps/frontend`) | Token pair + amount + slippage/deadline input, wallet connection, quote transparency (winner, output, price impact, gas), and sending the `executeSwap` tx with the backend-supplied calldata. |
| **Backend engine** (`apps/backend`) | Fan out to all providers concurrently with per-provider timeout/fallback, normalize + rank by net output, and build the executable payload (`targetContract`, `calldata`, `value`, `minimumOutput`, `deadline`). |
| **Provider adapters** | One per source. `fynd` is our internal Tycho-based router (runs on our hardware); OKX/1inch are external aggregator APIs. Each normalizes to a common `NormalizedQuote`. |
| **AggregatorRouter** (`packages/contracts`) | The deployed smart contract. Takes custody of input, executes provider calldata against an **allowlisted** target, enforces `minOut`/`deadline`, guards reentrancy, resets approvals, refunds dust, pays out. |

## 3. Off-chain optimization strategy

### Parallel race with timeout & fallback
All providers are queried concurrently (`asyncio.gather`). Each is bounded by an independent
`asyncio.wait_for` timeout (`PROVIDER_TIMEOUT_MS`). A provider that times out or errors is dropped
from the race — it never blocks or fails the overall response. The response returns as soon as the
slowest *surviving* provider answers (or the timeout elapses).

### Net-output ranking
Quotes are ranked by **net output**, not gross output:

```
net_output = amount_out − gas_cost_in_token_out
```

Both terms are in the output token's smallest units, so they are directly comparable. Gas is
estimated as `gas_estimate × gas_price` and converted into output-token units. Ranking on gross
`amount_out` would wrongly prefer a route that outputs marginally more but is far more expensive to
execute. Ties break deterministically by provider name.

### Payload construction & slippage
The winner is packaged for direct execution. `minimum_output = expected_output × (1 −
slippage_bps/10000)` is computed with integer math and enforced **on-chain** by the router, so a
stale or adverse quote reverts instead of filling at a bad price. An absolute `deadline` timestamp
is included and likewise enforced on-chain.

## 4. Request lifecycle (sequence)

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant FE as Frontend
  participant BE as Backend /quote
  participant SOL as Solver (parallel)
  participant P as Providers (fynd/OKX/1inch)
  participant WAL as Wallet
  participant RT as AggregatorRouter
  participant TG as Provider target

  User->>FE: pick pair, amount, slippage, deadline
  FE->>BE: POST /quote {tokenIn, tokenOut, amountIn, slippageBps}
  BE->>SOL: solve(request)
  par Parallel race (bounded by timeout)
    SOL->>P: get_quote() [fynd]
    SOL->>P: get_quote() [OKX]
    SOL->>P: get_quote() [1inch]
  end
  P-->>SOL: normalized quotes (slow/failed dropped)
  SOL->>SOL: enrich net_output, rank
  SOL-->>BE: ranked quotes
  BE->>BE: build payload (minOut, deadline)
  BE-->>FE: winner + candidates + calldata
  FE->>User: show best route (provider, output, impact, gas)
  User->>FE: click Swap
  FE->>WAL: executeSwap(SwapParams)
  WAL->>RT: tx with provider calldata
  RT->>RT: check deadline, target allowlist; pull tokenIn
  RT->>TG: call{value}(callData)
  TG-->>RT: tokenOut
  RT->>RT: require received ≥ minOut; reset approval; refund dust; take fee
  RT-->>User: tokenOut
```

## 5. Data model

The contract between frontend and backend is defined in `apps/backend/app/models.py` and mirrored
in `apps/frontend/src/types/quote.ts`. **All token amounts are integer strings in smallest units**
end to end (JSON → Pydantic → viem `BigInt`) — never floats — to preserve precision.

## 6. Testing strategy

| Layer | Tooling | Coverage |
| --- | --- | --- |
| Backend | pytest + pytest-asyncio | Net-output ranking, timeout/fallback, slippage/min-output math (providers mocked). |
| Contracts (unit) | Foundry | Happy path, deadline/slippage/target reverts, fee, access control, reentrancy, dust refund, no residual approvals. |
| Contracts (fork) | Foundry mainnet fork | Executes **real** provider calldata (Uniswap V2) end to end and verifies settlement ≥ `minOut`. |
| Frontend | Vitest | Formatting / quote-display smoke tests. |

## 7. Security considerations

See `packages/contracts/README.md` for the full router security surface (allowlisted targets,
reentrancy guard, balance-delta output check, approval reset, deadline). Every issue found during
development is logged in [`BACKLOG.md`](BACKLOG.md)'s Problems & Vulnerability Log, in the exact
format the AI Audit Report requires (`proj_req.md §2.2`).
