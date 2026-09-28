# Backlog & Issue Tracker

Task backlog and the **Problems & Vulnerability Log** for the SC4053 Meta-DEX Aggregator. This is
the working record that feeds the **AI Audit Report** (`proj_req.md §2`). Keep it current: as you
build and audit, tick tasks and log every issue in the table in §"Problems & Vulnerability Log".

Legend: `[ ]` todo · `[~]` in progress · `[x]` done.

---

## Milestones

### M0 — Tooling & scaffolding
- [x] Monorepo scaffolding (frontend / backend / contracts)
- [x] `architecture.md` with diagrams
- [ ] Install prerequisites: Node 22, uv (manages Python 3.11), Foundry (`foundryup`)
- [ ] `npm install`; backend `uv sync`; `forge install` (OZ + forge-std)
- [ ] Fill `.env` from `.env.example` (RPC URL, provider API keys)
- [ ] CI: run backend pytest + `forge test` + frontend vitest on push

### M1 — Backend race & ranking engine
- [x] OKX V6 adapter: HMAC signing + `/swap` + approve-spender (`providers/okx.py`)
- [x] Removed 1inch provider (dropped from the roster per decision).
- [x] 0x Swap API v2 adapter (`providers/zerox.py`) — live-verified (worked keyless; add
  `ZEROX_API_KEY` for rate limits). No token prices -> not gas-normalized (needs ETH/USD feed).
- [x] Binance Web3 adapter (`providers/binance.py`) — live-verified with a real key.
  `/api/v1/dex/aggregator/quote-and-swap`, X-OC HMAC signing, base `https://web3.binance.com/build`,
  vendor defaults to LiquidMesh. Not gas-normalized yet (no token prices -> needs ETH/USD feed);
  approval spender set to `tx.to` (confirm vs `/approve-transaction` if on-chain execution needs it).
- [x] LI.FI adapter (`providers/lifi.py`) — live-verified; supplies token_out_per_wei + price impact,
  parses hex value/gasLimit. Keyless works; `LIFI_API_KEY` raises rate limits.
- [x] Wire `fynd` adapter to the hosted Fynd API (`/v1/{chain}/quote`, `encoding_options.slippage`)
- [ ] Decide Fynd `sender` for execution through AggregatorRouter (set `AGGREGATOR_ROUTER_ADDRESS`)
- [x] **Gas normalization (ranking correctness).** Shared gas oracle in `pricing.py`: one uniform
  gas price from `RPC_URL` (keyless public fallback), applied to every provider's gas *units*.
  Each adapter supplies `token_out_per_wei` (OKX from its USD unit prices; Fynd backed out from
  `amount_out_net_gas`). Solver computes `gas_units x gas_price x token_out_per_wei` uniformly.
- [ ] OKX `estimateGasFee` is inconsistent/inflated (observed 216k vs 1.296M gas for the same
  WETH->USDC swap) — decide whether to cap/sanity-check it or prefer a different gas figure.
- [x] ETH->token_out price feed via our RPC (`pricing.fetch_token_out_per_wei`): on-chain Uniswap V3
  QuoterV2 `eth_call` (WETH->token_out for 1e18 wei), cached ~30s. Fills gas normalization for
  providers without token prices (0x, Binance) so all five rank on true net output. Extend
  `_QUOTER_V2`/`_WETH` maps for chains beyond mainnet; add a fallback source if a pair has no V3 pool.
- [ ] Confirm net-output conversion for stablecoin vs volatile output tokens
- [ ] Tune `PROVIDER_TIMEOUT_MS`; add per-provider metrics/logging

### M2 — Router contract & tests
- [x] `AggregatorRouter.sol` (allowlist, reentrancy, minOut, deadline, dust refund, fee)
- [x] Unit tests (happy path, reverts, fee, access control, reentrancy)
- [x] Mainnet-fork execution test (real Uniswap V2 calldata)
- [ ] Run Slither / static analysis on the router; triage findings
- [ ] Decide fee policy (bps + recipient) and default approved targets per chain
- [ ] Deploy to a testnet; record address in `.env` / README

### M3 — Frontend
- [x] Swap UI, wallet connect, quote card, execute hook
- [ ] ERC-20 allowance check + `approve` flow before `executeSwap`
- [ ] Real token list / search (replace `COMMON_TOKENS`)
- [ ] Tx status tracking (pending/confirmed/failed) via `useWaitForTransactionReceipt`
- [ ] Handle backend `502 no quote` and revert reasons in the UI

### M4 — Integration & validation
- [ ] End-to-end on a fork/testnet: quote → execute → settle
- [ ] Load/latency check of the parallel race (target quote latency)
- [ ] Testnet transaction hashes captured as evidence

### M5 — AI Audit Report
- [ ] §1 Initial Specification & System Scope
- [ ] §2 Development Methodology & AI Tooling (Claude Code, spec files, prompt workflow)
- [ ] §3 Specification Engineering & Prompt Logs
- [ ] §4 AI-Generated Architecture (from `architecture.md`)
- [ ] §5 Problems Discovered & Vulnerability Analysis (from the log below)
- [ ] §6 Validation Process & Testing Strategy (pytest / Foundry / Slither / fork)
- [ ] §7 Improvements & Refinements
- [ ] §8 Lessons Learned

---

## Problems & Vulnerability Log

For every major issue, fill all five columns (format per `proj_req.md §2.2`). This table *is* the
raw material for audit-report §5.

| # | Issue | Why AI made the mistake | Why it's problematic | How we fixed it | Evidence fix works |
|---|-------|-------------------------|----------------------|-----------------|--------------------|
| 1 | _e.g. arbitrary `call` target could drain user approvals_ | _example only — replace_ | _drainable funds via `transferFrom` on token target_ | _added owner `approvedTargets` allowlist for target + allowanceTarget_ | _`test_RevertWhen_TargetNotApproved` passes_ |
| 2 | | | | | |
| 3 | | | | | |

> Row 1 is a worked example showing the expected level of detail — replace or extend it with the
> issues your team actually finds. Candidate areas to probe: reentrancy, access control, slippage
> bypass, integer/rounding in net-output & fee math, unchecked external call returns, approval
> hygiene, gas-limit / griefing, provider response spoofing, front-end provider-state errors.

---

## Open questions / decisions

- [ ] Fee model: do we charge a protocol fee, and at what bps? (`AggregatorRouter.setFee`)
- [ ] Which chains do we support at launch, and which provider targets are approved on each?
- [ ] Buy orders (exact-output) — fynd only supports sell orders today (`docs/fynd.md`); out of scope?
- [ ] Where does `fynd` run for grading (local vs hosted), and is it in scope for the demo?
- [ ] **Fynd execution path**: Fynd's router pulls input via `transfer_from(sender, …)`. Executing
  *through* our `AggregatorRouter` requires the encoded `sender` to be the router's address and the
  router to hold + approve the input; executing *directly* from the wallet requires `sender` = taker.
  Pick one (config `AGGREGATOR_ROUTER_ADDRESS` selects it in `providers/fynd.py`). OKX/1inch have the
  same custody question. Fork-test whichever path we choose before demo.
