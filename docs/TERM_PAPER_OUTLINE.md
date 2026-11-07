# Term Paper — Outline for Approval

**Title:** *Security Issues in AlphaForce Aggregator: A Multi-Chain Meta-DEX Aggregator*
**Target:** IEEE conference, two-column, **6 pages** inclusive of references (+ optional appendix).
**Deliverable:** `paper/main.tex` + `paper/IEEEtran.cls`.

---

## 0. Ground truth re-verified against the repo (the prompt's figures are stale)

Per §3 of the prompt, **the repo wins**. I re-ran the suites on this machine today. Several numbers
in the prompt (inherited from the audit report's 2026-09-30 run) no longer hold:

| Claim in prompt / audit report | Re-measured today | Command |
| --- | --- | --- |
| Backend: 100.0% line, **99 tests** | **60 tests pass; 85% statement coverage** of `app/`. `solver.py`, `models.py`, `payload.py` at 100%; **`main.py` at 0%** (no endpoint tests) | `uv run pytest -q --cov=app` |
| Contracts: 100.0% line + branch, **56 tests + 4 fork** | **54 Foundry tests** (51 unit + 3 fork; 1 skipped without `RPC_URL`). `src/AggregatorRouter.sol`: **99.11% line, 96.82% stmt, 89.36% branch, 100% function** | `forge test`; `forge coverage --no-match-path 'test/fork/*'` |
| Frontend: 99.7%, 130 tests | **Not yet verified** — `npm install` still running (repo needs Node 22; only 12 `it()` blocks exist in `src/lib/*.test.ts`, so "130" looks unlikely) | `npx vitest run` |
| Issue log cites **seventeen** issues | **18 logged issues** (`BACKLOG.md` rows 2–19; row 1 is the worked example, not a finding) | — |
| Slither: no actionable issues | **Cannot re-run** — `slither` is not installed here. Will be cited as *prior* evidence, explicitly attributed to the earlier audit run, not re-asserted as current | — |
| Deployed routers | **Confirmed** from `broadcast/Deploy.s.sol/*/run-latest.json`: Arbitrum `0xFb4Cdba9…2Ac4`; Ethereum/Base/BSC `0xfb589513…1BF1` | — |

**This is good news for the argument, not bad.** The paper's sharpest claim — *full coverage and a
clean static-analysis run did not prevent a HIGH-severity fund-loss bug* — gets stronger when the
honest figures are 85% backend statements, 89% contract branches, and an entirely untested
`main.py`. I will state the real numbers and date them.

## 1. Blocking input I do not have

The **submitted AI Audit Report PDF is not on this machine** (searched `~/Downloads`, `~/Desktop`,
`~/Documents`; only SC4001 coursework turned up). Without it I cannot diff prose for
self-plagiarism. Mitigation: I will write every sentence fresh and never lift from
`docs/BACKLOG.md` (the audit report's own source), and I will reframe each item as a *threat-model*
property rather than an *AI-error* property, which is the §4 differentiator anyway. If you can drop
the PDF in the repo I will do a proper overlap pass. The templates **were** found
(`~/Downloads/paper-template-latex.zip` → `IEEEtran.cls` + `paper-template.tex`, both extracted and read).

## 2. Thesis

**Security**, argued comparatively on four grounds: (i) the router takes custody and executes
third-party-authored calldata, so the trust boundary is an *address* allowlist plus balance-delta
invariants, never calldata *semantics* — and that is inherent to our one architectural rule, not an
implementation slip; (ii) failures lose funds irreversibly, as our own HIGH finding #11 did
silently; (iii) `executeBridge` **cannot** enforce a destination `minOut` because no source-chain
contract can observe the destination; (iv) the surface is measured, not hypothetical — 18 logged
issues including three HIGH, found *despite* TDD, ~99% contract line coverage and static analysis.

**Privacy** is acknowledged and then *used*: we broadcast taker address and full trade intent to
five centralised APIs before any transaction exists, and that leaked intent is monetised as
sandwiching — so the privacy weakness **manifests as** a security loss. **Scalability** is
subordinated because the design already delegates it (routing off-chain, one settlement tx, L2
deployment); what remains (race timeout, API rate limits) is service engineering.

## 3. Page budget (6 pp)

| Section | Pages |
| --- | --- |
| Title/abstract/keywords + §I Introduction | 0.7 |
| §II-A Motivation | 0.5 |
| §II-B Literature survey | 0.8 |
| §III Observations and Analysis (6 subsections) | 1.9 |
| §IV Proposed Solutions (6 subsections) | 1.2 |
| §V Conclusion + AI-usage declaration | 0.35 |
| References (18 entries) | 0.55 |
| **Total** | **6.0** |
| Appendix (condensed issue table) — after references | +0.4 |

## 4. §III — the chosen six (threat-model-first, residual over fixed)

**Component I — on-chain settlement (`AggregatorRouter.sol`)**

1. **Unvalidated calldata semantics behind an address-only allowlist.** *The centrepiece.*
   `executeSwap` checks `approvedTargets[target]`, `allowanceTarget`, `target != tokenIn`
   (`AggregatorRouter.sol:229–235`) and then forwards arbitrary bytes via a raw `call`
   (`_executeCall`, `:393`). Nothing constrains **which function** runs on the approved target.
   Literature match is exact: the July 2024 LI.FI exploit drained ~$8–11.6M because
   `depositToGasZipERC20` passed user-controlled `_swapData` into `LibSwap.swap`'s low-level call
   without validating it "against a whitelist of approved contract addresses **and functions**".
   **And the allowlisted LI.FI router in our own `ApprovedTargets.sol` on all four chains is
   `0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae` — the same contract.** Honest asymmetry: the LI.FI
   loss was amplified by users' infinite approvals, and our router structurally holds *zero*
   standing allowances (just-in-time `forceApprove` + reset to 0, `:250–252`), so the amplifier is
   closed while the primary class is not. #14's `target == tokenIn` guard is defence-in-depth
   against a *mis-allowlisted token*, not against a *hostile selector on a legitimate target*.
2. **Cross-transaction value-flow invariants: balance delta and native accounting.** The only thing
   between a user and a lying provider is `received = balance(tokenOut) − tokenOutBefore ≥ minOut`
   (`:272`), plus "the router must retain nothing". This invariant class is subtle, and it is
   exactly where our HIGH-severity silent-loss bug lived (#11: native refund, now `:262–269`),
   along with #13 (`tokenIn == tokenOut` snapshot collision) and fee-on-transfer inputs. Line
   coverage asserted *that lines ran*, not *that the invariant held* — the honest gap is **property**
   coverage.
3. **Governance centralisation as a total-loss path.** One owner holds `setTargetApproval`,
   `setFee`, `pause`, `rescue` (`:169–210`). A single `setTargetApproval(hostile, true)` converts
   issue 1 from latent to live, and `rescue` can move any held balance. `Ownable2Step` (#16) raises
   the cost of a *mistake*, not of a *compromise*; there is no timelock, no multisig, and the
   deployed owner is an EOA.

**Component II — off-chain routing engine (FastAPI solver + five adapters)**

4. **Provider responses as a supply chain: calldata provenance, a self-anchored slippage floor, and
   manipulable ranking inputs.** (a) Five external APIs author the bytes the user signs; the solver
   swallows every provider error by design (`solver.py:_quote_with_timeout`), so a compromised
   provider is indistinguishable from a healthy one. (b) The floor the router enforces is derived
   from the **winner's own** self-reported output (`payload.apply_slippage`), with no cross-provider
   outlier check — the constrained party helps choose its own constraint. (c) Ranking inputs are
   trusted: `pricing.fetch_token_out_per_wei` reads an **instantaneous** V3
   `quoteExactInputSingle` spot price (no TWAP, no cross-check) from a keyless public RPC, and that
   scales gas cost in `net = amount_out − gas_cost`. #10 proves the ranking is corruptible by a
   wrong gas figure *accidentally*; therefore it is corruptible *deliberately*. (d)
   `solver.filter_executable` fails **open** (`return executable or quotes`), so a route the router
   cannot settle can still be surfaced. `/quote` and `/bridge` are unauthenticated.

**Component III — transaction lifecycle (frontend + wallet)**

5. **Intent leakage, MEV, and the safety–liveness tension in the deadline.** Full intent reaches
   five centralised APIs *before* a transaction exists, then the signed transaction crosses a public
   mempool; `minOut` + user slippage is the sole economic defence, and loose slippage widens the
   extractable envelope. The literature quantifies the loss (sandwiching, insertion attacks). Our
   #18 is a measured instance of the trade-off the mitigation literature predicts: a tight deadline
   is the obvious anti-staleness control, and tightening it to 10 min **cost liveness** (wallet-side
   private-relay delay → `DeadlineExpired` reverts on legitimate swaps), forcing 30 min.
6. **Cross-chain settlement trust.** `executeBridge` deliberately has no `minOut` (documented at
   `AggregatorRouter.sol:79–85`): the floor lives in the bridge's own `toAmountMin`. In
   direct-wallet mode there is no on-chain floor at all — only a client-side single-address check
   (`isTrustedBridgeTarget`, `chains.ts:69`). #19 showed this is a *security* property, not UX:
   Relay's off-chain-signed quote cannot survive delayed broadcast, whereas Across enforces its
   floor on-chain — and the current default **re-enables** Relay (`lifi_deny_bridges = ""`),
   trading ~3% output for a weaker settlement guarantee. Funds in flight are non-atomic.

## 5. §IV — mitigations, implemented vs. proposed (same order)

1. **Selector-level allowlisting and decode-and-verify** — *proposed, our strongest original
   contribution, most space.* Extend `approvedTargets` to `mapping(address ⇒ mapping(bytes4 ⇒ bool))`,
   reject calldata whose leading 4 bytes are unapproved, and for known shapes decode and assert the
   recipient is `address(this)` and the amount is `amountIn`. Directly targets the dominant exploit
   class and is exactly what the LI.FI post-mortem recommends. Cost/limits stated honestly:
   per-provider ABI maintenance, upgrade churn, and it is a necessary-not-sufficient control.
2. **Property-based and invariant testing** — *proposed.* Foundry invariant tests / Echidna over
   "router retains nothing", "caller is never net-worse than `minOut`", "no standing allowance
   survives". Grounded in the honest finding that line coverage did not catch #11.
3. **Approval hygiene** — *implemented* (zero standing allowances, `:250–252`, and the #14 guard
   with `test_RevertWhen_TargetEqualsTokenIn`); *proposed*: Permit2-style scoped, expiring approvals.
4. **Governance hardening** — *proposed.* Multisig + timelock on `setTargetApproval`/`rescue`;
   `Ownable2Step` already *implemented* (#16, `test_Ownable2Step_Handover`); monitored pause with
   an event-driven circuit breaker.
5. **Engine integrity** — *proposed.* Allowlist generated from one source of truth (today
   `config.APPROVED_TARGETS` and `ApprovedTargets.sol` are hand-mirrored); backend-signed quotes
   with expiry; cross-provider outlier rejection so the floor is not winner-anchored; TWAP or
   multi-source gas/price reads; fail-**closed** executability filter; rate limiting. *Implemented*:
   per-chain RPC and per-endpoint gas cache (#6, #10, with their regression tests).
6. **MEV and cross-chain** — *proposed.* Private transaction relays, enforced dynamic slippage
   bounds, and a deadline chosen from measured broadcast latency rather than convention; prefer
   bridges with on-chain-enforced destination floors, with in-flight state surfaced to the user.

## 6. References (18, every one verified today, every one cited in text)

Smart-contract security: Atzei/Bartoletti/Cimoli (POST 2017, LNCS 10204, 164–186); Luu et al. (CCS
2016, 254–269). Tooling and its limits: Feist/Grieco/Groce — Slither (WETSEB 2019, 8–15);
Grieco/Song/Cygan/Feist/Groce — Echidna (ISSTA 2020, 557–560); **Groce/Feist/Grieco/Colburn — flaws
found in paid audits (FC 2020, LNCS 12059, 634–653)**, the anchor for "coverage ≠ security". MEV:
Daian et al. (IEEE S&P 2020, 910–927); Zhou/Qin/Torres/Le/Gervais (IEEE S&P 2021, 428–445);
Qin/Zhou/Gervais (IEEE S&P 2022, 198–214); Torres/Camino/State (USENIX Sec. 2021, 1343–1359);
Heimbach/Wattenhofer (AFT 2022, 47–60). Bridges: Lee/Murashkin/Derka/Gorzny (arXiv:2210.16209);
M. Zhang/X. Zhang/Barbee/Y. Zhang/Lin (arXiv:2312.12573) — both cited as preprints, since I could
not firmly confirm the conference versions. Incident: two independent security-firm analyses of the
July 2024 LI.FI exploit (SolidityScan; Verichains), with the loss given as a **range** (~$8M vs
~$11.6M) because the sources disagree. Standards: EIP-7528 (the native sentinel we use), EIP-2612 /
Uniswap Permit2, OpenZeppelin `Ownable2Step`/`ReentrancyGuard`. AI-assisted code: Perry/Srivastava/
Kumar/Boneh (CCS 2023, 2785–2799). Narayanan et al. (2016) for the opening blockchain framing.

Dropped as unverifiable: the "1inch" framing (we never shipped it) and any dollar figure I could
not attribute to a named source.

## 7. Figures and tables

- **Table I** — trust boundaries: component / what is enforced / by which mechanism / residual
  exposure. Earns its space; it *is* the threat model in one view.
- **Figure 1** — one small trust-boundary data-flow diagram (redrawn from `docs/architecture.md`,
  our own work), showing where third-party bytes enter and where enforcement sits. Needs `tikz`
  added to the template preamble.
- **Appendix Table II** — condensed issue summary (id / severity / component / residual-or-fixed).

## 8. Known deliverable limitation

**`pdflatex` is not installed on this machine**, so I cannot compile or report a true page count. I
will instead budget by section as above, keep the source conservative (no oversized float), and
state the blocker plainly in my hand-off. The `.tex` will be complete and correct. `TODO` markers
will be left **only** for the three author emails and the exact NTU AI-declaration wording.
