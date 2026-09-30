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
    UI["Frontend"]
    Wallet["Wallet"]
  end

  subgraph Backend["Backend (FastAPI)"]
    API["FastAPI Server"]
    Solver["Solver"]
    subgraph Adapters
      direction LR
      Fynd["fynd"]
      Okx["okx"]
      Binance["binance"]
      ZeroX["zerox"]
      Lifi["lifi"]
    end
  end

  subgraph Sources
    direction LR
    Tycho
    OkxAPI["OKX"]
    BinAPI["Binance"]
    ZxAPI["ZeroX"]
    LifiAPI["LIFI"]
  end

  subgraph Chain["On-chain (Ethereum)"]
    subgraph Router["AggregatorRouter — settlement only"]
      direction TB
      Check["1 · Check<br/>deadline · target allowlisted"]
      Exec["2 · Take tokens · call allowlisted target"]
      Payout["3 · Verify output ≥ minOut · pay user"]
      Check --> Exec --> Payout
    end
    Target["Provider's settlement<br/>contract (allowlisted)"]
    Pools[("DEX Pools")]
  end

  UI --> API --> Solver --> Adapters
  Fynd --> Tycho
  Okx --> OkxAPI
  Binance --> BinAPI
  ZeroX --> ZxAPI
  Lifi --> LifiAPI
  Solver --> API
  UI --> Wallet --> Check
  Exec --> Target --> Pools
  Payout -.tokenOut.-> Wallet
```

| Component | Responsibility |
| --- | --- |
| **Frontend** (`apps/frontend`) | Token pair + amount + slippage/deadline input, wallet connection, quote transparency (winner, output, price impact, gas), and sending the `executeSwap` tx with the backend-supplied calldata. |
| **Backend engine** (`apps/backend`) | Fan out to all providers concurrently with per-provider timeout/fallback, normalize + rank by net output, and build the executable payload (`targetContract`, `calldata`, `value`, `minimumOutput`, `deadline`). |
| **Provider adapters** | One per source. `fynd` is our internal Tycho-based router (runs on our hardware); OKX/1inch are external aggregator APIs. Each normalizes to a common `NormalizedQuote`. |
| **AggregatorRouter** (`packages/contracts`) | The deployed smart contract. Validates inputs (non-zero `amountIn`, distinct `tokenIn`/`tokenOut`, `target`/`allowanceTarget` allowlisted **and** `≠ tokenIn`), takes custody, JIT-approves the spender, executes provider calldata against an **allowlisted** target with a **bounded revert-data copy**, enforces `minOut`/`deadline`, guards reentrancy (`nonReentrant`, `Pausable`), resets approvals, refunds unspent ERC20 **and** native, takes fee, pays out. Admin surface uses **two-step ownership** (`Ownable2Step`). |

### Provider adapter pattern

Each quote source is wrapped in an **adapter** that conforms to one target interface, so the solver
depends only on the abstraction and never on any concrete source. Adding or removing a provider
means adding an adapter and registering it in `build_providers` — no solver changes.

```mermaid
classDiagram
  class Provider {
    <<abstract>>
    +str name
    +get_quote(req) NormalizedQuote
  }

  class FyndProvider
  class OkxProvider
  class ZeroExProvider
  class BinanceProvider
  class LifiProvider

  Provider <|-- FyndProvider
  Provider <|-- OkxProvider
  Provider <|-- ZeroExProvider
  Provider <|-- BinanceProvider
  Provider <|-- LifiProvider

  Solver ..> Provider : depends on interface

  FyndProvider ..> Tycho : delegates
  OkxProvider ..> OKX_API : delegates
  ZeroExProvider ..> ZeroX_API : delegates
  BinanceProvider ..> Binance_API : delegates
  LifiProvider ..> LIFI_API : delegates
```

- **`Provider`** (`app/providers/base.py`) is the target interface: one method, `get_quote(req) →
  NormalizedQuote`.
- The five concrete adapters **realize** that interface, each **delegating** to a different adaptee
  (fynd → Tycho on our hardware; the rest → external aggregator APIs) and translating its response
  into the common `NormalizedQuote`.
- The **Solver** codes to the abstraction (dependency inversion), which is what keeps the parallel
  race and net-output ranking source-agnostic.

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
  RT->>RT: validate deadline, amountIn>0, tokenIn≠tokenOut,<br/>target/allowanceTarget allowlisted & ≠ tokenIn
  RT->>RT: snapshot balances; pull tokenIn; JIT-approve allowanceTarget
  RT->>TG: call{value}(callData) [bounded revert-data]
  TG-->>RT: tokenOut
  RT->>RT: reset approval; refund unspent tokenIn + leftover ETH
  RT->>RT: measure output delta ≥ minOut; take fee; pay user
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

The router's defense surface (see `packages/contracts/README.md` for the full write-up):

- **Allowlisted targets** — `target` and `allowanceTarget` must be owner-approved; as
  defense-in-depth, either equal to `tokenIn` is rejected (`InvalidTarget`), closing the
  `target == token` + `transferFrom` approval-drain vector even if a token were mis-allowlisted.
- **Balance-delta output check** — measured output (never the provider's claimed output) must
  clear `minOut`, which also makes fee-on-transfer / rebasing **input** tokens safe (the true
  unspent amount is refunded).
- **No standing state** — `executeSwap` is atomic and `nonReentrant`; the input approval is granted
  just-in-time and reset to zero, and every unspent input (ERC20 **and** native) is refunded, so the
  router never holds standing balances or allowances between transactions.
- **Input validation** — non-zero `amountIn`, distinct `tokenIn`/`tokenOut`, and strict native-value
  accounting (`InvalidNativeValue`).
- **Returndata-bomb guard** — a failed target call copies at most `MAX_RETURNDATA` (256) bytes of
  revert data, so a misbehaving target can't grief the caller's gas.
- **Deadline** enforced on-chain; **`Pausable`** kill-switch; **two-step ownership**
  (`Ownable2Step`) on the admin surface (allowlist / fee / pause / rescue).

Every issue found during development is logged in [`BACKLOG.md`](BACKLOG.md)'s Problems &
Vulnerability Log, in the exact format the AI Audit Report requires (`proj_req.md §2.2`).
