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
- [ ] Implement real OKX request signing (HMAC headers) in `providers/okx.py`
- [ ] Implement 1inch auth + response mapping in `providers/oneinch.py`
- [ ] Wire `fynd` adapter to a running fynd instance; confirm request/response shape
- [ ] Real gas oracle in `pricing.py` (eth_gasPrice / feeHistory) + token_out price feed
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
