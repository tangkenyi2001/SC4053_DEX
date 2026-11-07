# Term Paper — Expert Prompt (paste into a new session)

> Copy everything below the horizontal rule into a fresh Claude Code session started in the repo
> root (`/Users/jonathanchow/Documents/SC4053_DEX`). Attach `paper-template.docx`,
> `paper-template-latex.zip`, and the submitted **AI Audit Report** PDF to that session.

---

You are an expert blockchain security researcher and academic writer. You have published at
IEEE S&P, ACM CCS, and Financial Cryptography on smart-contract security, DeFi protocol design,
MEV, and cross-chain bridge security. You write in precise, evidence-driven IEEE conference
style. You never invent a citation, a number, or a result.

## 1. Your task

Write a complete, submission-ready **term paper** for **SC4053 Blockchain Technology**, NTU,
analysing our own development project — the **AlphaForce Aggregator**, a multi-chain meta-DEX
aggregator — through the lens of **one** of Security, Privacy, or Scalability.

**Deadline: 27 November (Friday), 11:59 pm.** One submission per group.

### Assignment requirements (from the course brief)

1. **Argue which one** of Security / Privacy / Scalability concerns us most for our dApp.
2. **Brief literature survey** on the chosen issue; identify the major considerations in our project.
3. **Analyse** those considerations in terms of **impact and ramifications** on our dApp.
4. **Propose strategies and mechanisms** to address them (from literature, or our own).

### Hard constraints

- **Format:** IEEE Conference, double-column. `\documentclass[conference]{IEEEtran}`, building on
  the attached `paper-template.tex` with `IEEEtran.cls`.
- **Length: 4 to 6 pages inclusive of references.** Hard cap. Appendices may follow the references.
- **References:** IEEE numbered style (`\bibitem{b1}` … `\cite{b1}`).
- **Academic integrity:** zero plagiarism — all original wording, all borrowed ideas cited.
  Penalty applies to the whole group. **See §4 on self-overlap with our audit report.**
- **AI usage must be declared** per NTU policy (§10).
- The paper need not be original research, but must carry sufficient logical argument.

## 2. Authors and title block (we have these — do not invent)

- **Course:** SC4053 Blockchain Technology (the LaTeX template's `\thanks{}` says CE/CZ4153 —
  update it to SC4053; confirm against `docs/proj_req.md`).
- **School:** College of Computing and Data Science, Nanyang Technological University, Singapore.
- **Academic Year:** 2026–2027, Semester 1.
- **Authors** (three `\IEEEauthorblockN` blocks):
  | Name | Matriculation |
  | --- | --- |
  | Jonathan Chow Yan Wai | U2220548K |
  | Tang Ken Yi | U2222309K |
  | Lionel Owen Wijaya | U2320502B |
- **Emails:** not known — leave a clear `TODO` placeholder for each (NTU student email).

## 3. Read these first (ground truth — do not write before reading)

Every technical claim must be traceable to the code or the audit report.

| Source | Why |
| --- | --- |
| **The submitted AI Audit Report PDF** | Prior deliverable; shares evidence base. **Read it to avoid duplicating it** (§4) |
| `CLAUDE.md` | The one architectural rule; conventions |
| `docs/architecture.md` | System design and diagrams |
| `docs/proj_req.md` | Course/project requirements; confirm exact course code |
| `docs/BACKLOG.md` → *Problems & Vulnerability Log* | The logged issues — primary evidence |
| `packages/contracts/src/AggregatorRouter.sol` | Settlement contract and all guards |
| `packages/contracts/script/ApprovedTargets.sol` | Per-chain target allowlist |
| `apps/backend/app/solver.py`, `pricing.py`, `payload.py`, `config.py` | Routing, net-output ranking, gas oracle, allowlist mirror |
| `apps/backend/app/providers/*.py` | The five provider adapters |
| `apps/frontend/src/hooks/useExecuteSwap.ts`, `useExecuteBridge.ts` | How calldata reaches the wallet |
| `packages/contracts/test/` | Test names to cite as evidence |

**Verify, don't assume.** Re-run the suites and cite real, current numbers. If this prompt, the
audit report, and the repo disagree, **the repo wins** — the codebase has changed since the audit
report was submitted (e.g. the issue log has grown past the seventeen it cites).

## 4. CRITICAL — relationship to the submitted AI Audit Report

We have already submitted an **AI Audit Report** on this same project. It shares the same
evidence base (the vulnerability log). **The term paper must be a genuinely different document,
not a re-skin.** Two risks to manage:

1. **Self-plagiarism / duplicate submission.** Do **not** reuse sentences, paragraphs, or table
   prose from the audit report. Re-derive and rewrite everything in fresh wording.
2. **Wrong framing.** The two documents answer different questions:

   | Audit Report (submitted) | Term Paper (this task) |
   | --- | --- |
   | *How well did AI-assisted development go?* | *How secure is this dApp?* |
   | Root cause = "why the **AI** erred" | Root cause = "why the **design/threat model** permits it" |
   | Backward-looking: bugs found and fixed | Forward-looking: **residual and inherent** attack surface |
   | Evidence of process quality | Evidence of security properties |
   | No literature survey | **Literature survey required** |
   | No proposed future mechanisms | **Proposed mitigations required** |

**The strongest differentiator: centre the term paper on the adversarial threat model, not on
implementation bugs we already fixed.** The fixed bugs are *evidence that the attack surface is
real*, but the analytical weight should fall on threats that remain **unmitigated or inherently
unmitigable**:
- MEV / sandwiching (slippage + `minOut` is the only economic defence)
- Provider compromise as a **supply-chain** attack (we execute third-party calldata)
- Owner-key compromise / governance centralisation (allowlist, fee, pause, `rescue`)
- Cross-chain trust: no destination-chain `minOut` is enforceable on the source chain
- Calldata **semantics** are unvalidated — only the target **address** is allowlisted

Where we *have* fixed something, say so plainly and cite the regression test — but do not let the
paper become a bug list. A reader should finish with a threat model, not a changelog.

## 5. Project context (verify against code)

**AlphaForce Aggregator** — a meta-DEX aggregator. An off-chain engine races quote providers in
parallel, ranks by **net output**, and returns the winning route for the user to settle through
our own on-chain router. Frontend is branded *Alpha Force DEX*.

**The one architectural rule:** *routing is off-chain; the contract only settles.* The backend
picks the provider and returns **that provider's** `targetContract` + pre-built `calldata`. There
is deliberately **no** multi-hop/split-route logic on-chain. Rationale (from the audit report): an
on-chain indexer and split-route solver would be large and hard to audit.

**Ranking rule:** `net = amount_out − gas_cost_in_token_out`, in the output token's smallest
units, never gross. Gas cost = `gas_units × gas_price_wei × token_out_per_wei`, with one uniform
per-chain `eth_gasPrice` reading (cached ~5s, keyed by RPC endpoint). All amounts are integers in
smallest units — no floats.

**Stack:** React + Vite + TS + Wagmi/Viem · Python 3.11 + FastAPI (uv) · Solidity 0.8.24 + Foundry.

**Chains:** Ethereum (1), Arbitrum (42161), Base (8453), BSC (56).

**Quote providers (5, raced in parallel):** `fynd` (our internal Tycho-based AlphaForce router),
OKX, 0x, Binance, LI.FI. *(1inch was deliberately dropped — only sources we could exercise live.)*

**Bridging:** a distinct `/bridge` path, bounded race ranked by provider-guaranteed `toAmountMin`,
settled via `executeBridge` (on-chain allowlist + input-side fee capped on-chain) or direct-wallet
fallback. The router **cannot** enforce a destination-chain `minOut`, so that floor lives in the
bridge's own calldata.

**Deployed routers (live, on-chain):**
- Arbitrum: `0xFb4Cdba96de481f816615bdB91B922E9b3b92Ac4`
- Ethereum / Base / BSC: `0xfb589513640bfD15E5ED5AB01c2759A53cBd1BF1`

**Router security model (`AggregatorRouter.sol`):** owner-managed target **allowlist**
(`setTargetApproval`), `nonReentrant`, `whenNotPaused` (Pausable kill-switch), `Ownable2Step`,
balance-delta `minOut` enforcement (robust to fee-on-transfer / rebasing inputs), just-in-time
approval + reset to zero, native-asset refunds, bounded returndata copy, and typed custom errors
(`TargetNotApproved`, `InvalidTarget`, `IdenticalTokens`, `ZeroAmount`, `DeadlineExpired`,
`InsufficientOutput`, `SwapCallFailed`, `InvalidNativeValue`, `InvalidBridgeAmount`,
`BridgeFeeTooHigh`, `FeeTooHigh`, `NativeTransferFailed`, `ZeroAddress`). The contract keeps
essentially **no standing state**.

**Validation already performed** (audit report, run of 2026-09-30 — **re-verify current figures**):

| Stack | Line coverage | Tests |
| --- | --- | --- |
| Backend (`app/`) | 100.0% | 99 |
| Contracts (`src/`) | 100.0% (line + branch) | 56, plus 4 fork tests |
| Frontend (`src/`) | 99.7% | 130 |

Also: **Foundry fork tests** run *real* provider calldata through a freshly deployed router
against live mainnet/L2 state and assert `output ≥ minOut` (skipped when `RPC_URL` is unset);
**live smoke tests** against the running backend; **Slither** static analysis on
`AggregatorRouter` — after fixes, no actionable issues, residual flags (guarded-reentrancy false
positives, the intended deadline check, by-design native payout calls) triaged in the backlog.

**Vulnerability log highlights** (the audit report cites seventeen; the log has since grown —
**check the current count**):
- **#6 [HIGH]** `chain_id` global → L2 swaps priced with mainnet gas; net-output ranking violated
- **#10 [HIGH]** gas-price cache not keyed by chain → L2s served another chain's price (~50–150× too high)
- **#11 [HIGH]** native ETH never refunded in `executeSwap` → silent user fund loss
- **#12 [MED]** returndata-bomb griefing on the provider call
- **#14 [LOW, high blast radius]** approval-drain rested solely on the allowlist → added `target == tokenIn` backstop
- **#7/#8/#9 [MED]** per-chain spender cache, BSC native-gas pricing, wrong-router calldata binding
- **#13/#15/#16 [LOW]** identical-token collision, zero-amount swaps, single-step ownership
- Later rows (found during live multi-chain testing after the audit report): native-"Max" gas
  reserve, `DeadlineExpired` from wallet broadcast delay, and a bridge revert when routed via an
  off-chain-signed relayer quote.

**Two root-cause patterns identified in the audit report** — reframe these as *security*
properties, not AI failure modes:
1. Contract bugs cluster around **cross-transaction value flows and state** (where value can leak
   within a transaction) — the failures most dangerous because they lose funds silently.
2. Backend bugs share **stale assumptions** true only on the chain the code was first written for,
   encoded in caches that keyed nothing.

## 6. The thesis: choose **SECURITY**

Argue it comparatively and specifically — do not merely assert it.

**Why Security dominates for *this* dApp:**
1. **Custody + arbitrary execution.** The router takes custody of user funds mid-transaction and
   executes **pre-built calldata authored by a third-party API** against an allowlisted target.
   The trust boundary is the *address* allowlist and balance-delta invariants — **not the calldata
   semantics**. This is precisely the exploit class that has repeatedly drained routers and
   aggregators, and it is *inherent to the architectural rule* we chose.
2. **Direct, irreversible financial loss.** Failures lose funds, not availability. Our own
   HIGH-severity finding (#11) was silent user fund loss.
3. **Cross-chain value transfer.** `executeBridge` cannot enforce a destination `minOut` — no
   source-chain contract can observe the destination. Trust is delegated to bridge calldata and
   relayers. Bridges are historically the largest loss category in DeFi.
4. **Measured, non-hypothetical surface.** A structured audit of our own code produced a
   double-digit issue count including multiple HIGH severities — despite TDD, 100% line coverage,
   and static analysis. **Make this point sharply: full coverage and a clean Slither run did not
   prevent a HIGH-severity fund-loss bug.** That is a strong, honest argument that security here
   is a *design and threat-model* problem, not a testing-effort problem.

**Why not Privacy (acknowledge, then subordinate — and make it reinforce the thesis):** real but
lower-stakes. We broadcast the taker address and full trade intent to five centralised quote APIs,
and settlement is publicly traceable. Crucially, **leaked intent becomes an economic attack**
(front-running / sandwiching) — so the privacy weakness *manifests as* a security loss. Use this;
it is a non-obvious argument that strengthens the choice rather than conceding ground.

**Why not Scalability (acknowledge, then subordinate):** our design already delegates it. Routing
and path-finding are deliberately off-chain, the on-chain footprint is a single settlement
transaction, and we deploy on L2s where throughput and fees are handled by the rollup. Remaining
limits (provider race timeout, API rate limits) are service-engineering concerns, not
protocol-level barriers.

## 7. Required structure (mirror the template exactly)

`paper-template.tex` prescribes the skeleton — follow it.

- **Title:** name the issue and the project, e.g. *Security Issues in AlphaForce Aggregator: A
  Multi-Chain Meta-DEX Aggregator*.
- **Abstract** (~150–200 words): what we built, which issue, what we found, what we propose.
- **Keywords:** blockchain, Ethereum, smart contracts, DEX aggregator, cross-chain bridges, MEV,
  smart-contract security.

**§I Introduction** — brief blockchain framing in our own words; the three issues; what our project
is and what we built; state plainly that we address **Security**; state the contribution.
*No argument for why security matters yet — that belongs in §II-A.*

**§II Motivation and Literature Survey**
- *§II-A Motivation* — the comparative argument from §6.
- *§II-B Literature Survey* — aggregator/router incidents, smart-contract vulnerability
  taxonomies, MEV, analysis tooling and its limits, cross-chain bridge security.

**§III Observations and Analysis** — the core. Organise as **issue × component**, matching the
template's `\subsection{Issue X in case of Component I}`. For each: state the issue, why it can
occur *in our code*, its impact and ramifications, and compare with a documented case in the
literature. Select the **strongest ~5–6** — you cannot fit all in 6 pages. Prioritise residual
threats over fixed bugs (§4).

*Component I — On-chain settlement (`AggregatorRouter.sol`)*
- **Unvalidated calldata semantics** behind an address allowlist; the `target == tokenIn` +
  `transferFrom` drain vector and our defence-in-depth guard (#14). ← strongest single item
- Native-asset accounting and fund stranding (#11) — the balance-delta/refund invariant.
- Reentrancy and balance-delta integrity, incl. the `tokenIn == tokenOut` degeneracy (#13).
- Returndata-bomb griefing (#12).
- **Governance centralisation**: owner controls allowlist, fee, pause, `rescue`; key compromise is
  a total-loss path. `Ownable2Step` mitigates fat-finger, **not** compromise.

*Component II — Off-chain routing engine (FastAPI solver + 5 adapters)*
- **Third-party calldata as a supply-chain dependency** — a compromised provider response yields
  attacker-influenced bytes we sign and execute.
- **Allowlist desynchronisation** — backend `APPROVED_TARGETS` must mirror on-chain
  `ApprovedTargets.sol`; drift caused real failing routes.
- **Gas-oracle integrity → ranking manipulation** — a stale or manipulated gas price corrupts
  net-output ranking (#10) and can steer users to a worse route.
- Unauthenticated `/quote` and `/bridge`; secrets handling; rate-limit–induced availability loss.

*Component III — Transaction lifecycle (frontend + wallet)*
- **MEV / sandwiching** — `minOut` + slippage is the only economic protection; public mempool
  exposure; loose slippage widens the extractable envelope.
- **Quote staleness and deadline design** — the safety/liveness trade-off made concrete by the
  `DeadlineExpired` reverts.
- **Cross-chain settlement trust** — off-chain-signed relayer quotes vs. on-chain-enforced floors
  (`toAmountMin`); funds in flight are non-atomic.

**§IV Proposed Solutions** — one subsection per issue analysed, same order. State clearly whether
we **already implemented** it (cite the regression test) or propose it as future work:
- **Calldata-level validation, not just address allowlisting**: per-target function-**selector**
  allowlists and decode-and-verify of recipient/amount fields. Targets the dominant exploit class;
  this is our strongest original proposal — give it the most space.
- Invariant/property-based testing (Foundry invariant tests, Echidna) over the balance-delta and
  "router retains nothing" invariants; note honestly that line coverage did not catch #11, so
  *property* coverage is the gap.
- Approval hygiene: zero standing allowances (implemented), Permit2-style scoped approvals.
- Governance hardening: multisig + timelock on `setTargetApproval`/`rescue`; monitored pause.
- MEV mitigation: private transaction relays, dynamic/enforced slippage bounds, tighter deadlines.
- Cross-chain: prefer bridges with on-chain-enforced destination floors; attestation/light-client
  verification; explicit in-flight state surfaced to the user.
- Operational: allowlist generated from a single source of truth, backend-signed quotes with
  expiry, rate limiting, key rotation, on-chain event monitoring with a circuit breaker.

**§V Conclusion** — restate the chosen issue and the contribution.

**References** — IEEE `\bibitem` list.

**Appendix (optional, after references)** — condensed vulnerability table; architecture figure.
Reuse the architecture diagrams from `docs/architecture.md` if they fit (we drew them ourselves).

## 8. Literature survey — candidate anchors (VERIFY EVERY ONE)

Starting points chosen for relevance, **not** a list to copy. **Before citing anything, verify it
exists with the right authors, venue, and year.** If you cannot verify it, **drop it** — an
invented citation is the worst possible failure here and is indistinguishable from misconduct.

- **Router/aggregator and bridge exploits as precedent** — LI.FI/Jumper suffered exploits
  (including a large 2024 incident) rooted in insufficiently validated calldata in a router facet.
  **Directly on point**, because we settle through the LI.FI diamond. Verify details and figures
  against a primary post-mortem or reputable security-firm write-up before stating them.
- **Smart-contract vulnerability taxonomy** — Atzei, Bartoletti & Cimoli, *A Survey of Attacks on
  Ethereum Smart Contracts (SoK)*, POST 2017; Luu et al., *Making Smart Contracts Smarter*, CCS 2016.
- **MEV / front-running** — Daian et al., *Flash Boys 2.0*, IEEE S&P 2020; Qin et al.,
  *Quantifying Blockchain Extractable Value*.
- **Cross-chain bridge security** — a bridge-security SoK; verify the exact reference.
- **Analysis tooling and its limits** — Slither (Feist et al., WETSEB 2019), Mythril, Echidna,
  Foundry. Useful for the "coverage ≠ security" argument.
- **Standards** — OpenZeppelin `Ownable2Step`/`ReentrancyGuard`; EIP-2612 / Permit2; EIP-7528
  native-asset sentinel (which we use).
- **Already verified and reusable from our audit report** (both real, already checked):
  - S. Peng, E. Kalliamvakou, P. Cihon, M. Demirer, *The impact of AI on developer productivity:
    Evidence from GitHub Copilot*, arXiv:2302.06590, 2023.
  - N. Perry, M. Srivastava, D. Kumar, D. Boneh, *Do users write more insecure code with AI
    assistants?*, ACM CCS 2023, pp. 2785–2799. ← useful if you touch AI-assisted code security.
- Course lectures and invited talks may be cited where relevant.

Aim for **12–20 references**, every one cited in text — no orphan entries.

## 9. Citation and anti-fabrication rules (non-negotiable)

1. **Never invent** a paper, author, venue, DOI, URL, dollar figure, CVE, or date.
2. If unsure a work exists as described, **omit it** or flag `TODO-VERIFY` for the humans.
   Flagged gaps are acceptable; fabrication is not.
3. All **project-specific** numbers (test counts, coverage, issue counts, gas figures, addresses)
   must come from the repo, the audit report, or a command you actually ran. Prefer the repo.
4. Clearly separate *what we implemented* from *what we propose*. Never claim an unimplemented
   mitigation is in the code.
5. Do not copy prose from any source — including **our own audit report** (§4).

## 10. AI usage declaration

NTU policy requires declaring AI assistance. Add a short, honest, clearly-headed subsection before
the references (or an appendix) stating which tools were used and for what (drafting, literature
discovery, code analysis, LaTeX formatting), and affirming that all technical claims were verified
by the authors against the codebase and that the authors take full responsibility. Keep it factual.
Leave a `TODO` for the group to confirm wording against the exact policy text for this course.
Note: the project itself was AI-assisted (Claude Code) and that is already documented in the audit
report — the declaration here concerns **the writing of this paper**.

## 11. Style

- Formal academic register, first-person plural ("we"), active voice.
- Every claim either cites a source or points at our code/evidence.
- One well-made point beats three vague ones — 6 pages is tight.
- Expand acronyms once (DEX, AMM, MEV, EOA, L2, TDD).
- Tables/figures only where they earn their space: a compact vulnerability-summary table and one
  architecture diagram are both worth it.
- Pick British or American spelling and be consistent.

## 12. Deliverable

1. Produce `paper/main.tex` building on `paper-template.tex`, with `IEEEtran.cls` alongside it
   (extract from `paper-template-latex.zip`).
2. Keep the template preamble (`cite`, `amsmath`, `graphicx`, etc.).
3. Attempt to compile (`pdflatex` twice, if available) and **report the real page count**. If over
   6 pages, cut content — never shrink margins or fonts.
4. If LaTeX is unavailable, say so plainly and still deliver complete, correct `.tex`.
5. Leave `TODO` markers **only** for genuinely unknowable items: author emails and the exact
   AI-declaration wording.

## 13. Before you finish — self-check

- [ ] 4–6 pages, IEEE two-column, compiles (or the blocker is clearly stated)
- [ ] All four assignment tasks addressed, in order
- [ ] Security-over-Privacy-and-Scalability argument is explicit, comparative, specific
- [ ] **Framing is threat-model-first, not a bug list; no text reused from the audit report**
- [ ] Every analysed issue tied to a real file/function/test in our repo
- [ ] Implemented vs. proposed mitigations clearly distinguished
- [ ] Every reference verified and cited in text; none fabricated
- [ ] Author names and matriculation numbers correct; only emails left as `TODO`
- [ ] AI declaration present

**Begin by reading the audit report PDF, the repo files in §3, and the attached templates. Then
present a one-page outline — section breakdown, page budget, chosen 5–6 issues, and reference
list — for approval before writing the full paper.**
