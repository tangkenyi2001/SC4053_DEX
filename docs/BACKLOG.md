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

### M1.5 — Multi-chain swap (Phase 1)
- [x] `chain_id` is a per-request field (`QuoteRequest.chain_id`), threaded through all five
  adapters instead of the global `settings.chain_id`.
- [x] Per-chain RPC selection (`Settings.rpc_urls_for`): user's keyed `RPC_URL` only for its own
  chain, keyless public node per chain otherwise — a mainnet key never reads L2/BSC gas.
- [x] Extended the on-chain price quoter to all four chains: Uniswap V3 QuoterV2 on 1/42161/8453,
  **PancakeSwap V3** QuoterV2 on 56 (BSC), with a per-chain wrapped-native map (WETH / WBNB) and
  PancakeSwap fee tiers. Verified addresses against each DEX's official deployment docs.
- [x] OKX approve-spender cache keyed by `chain_id` (was a single instance slot).
- [x] `Settings.router_address_for(chain_id)` — resolves the custody/sender router per chain;
  non-default chains fall back to the taker until their router is deployed.
- [x] Per-chain approved-target allowlist registry (`script/ApprovedTargets.sol`) + deploy script
  that applies it by `block.chainid` (Phase 5). Actual per-chain deployment (broadcast) is a manual
  step (needs a funded deployer key).
- [x] **Frontend multi-chain (Phase 2):** chain selector (`ChainSelect`), wagmi chains
  `[mainnet, arbitrum, base, bsc]`, per-chain token lists (curated + LI.FI + paste-address),
  per-chain router map (`lib/chains.routerAddressFor`), `VITE_CHAIN_ID` now consumed
  (`DEFAULT_CHAIN_ID`), and mainnet un-hardcoded in the swap button / explorer links. Verified in
  the browser (chain switch resets the pair; BSC loads WBNB/USDT + LI.FI list). tsc clean, 12
  vitest pass, production build OK.
- [ ] Per-chain deployed router addresses in env (`VITE_ROUTER_<chainId>`) once contracts ship
  (Phase 5) — until then the swap button correctly shows "Router not configured" per chain.

### M2 — Router contract & tests
- [x] `AggregatorRouter.sol` (allowlist, reentrancy, minOut, deadline, dust refund, fee)
- [x] Unit tests (happy path, reverts, fee, access control, reentrancy)
- [x] Mainnet-fork execution test (real Uniswap V2 calldata)
- [x] Run Slither / static analysis on the router; triage findings (Slither clean of actionable
  findings on `AggregatorRouter.sol`; remaining flags are guarded-reentrancy false positives,
  the intended deadline `block.timestamp` check, and by-design payout `call`s — see log rows 11–16)
- [x] Default approved targets per chain — `script/ApprovedTargets.sol` (fynd/OKX/0x/Binance/LI.FI
  settlement + spender addresses, captured live per chain); `Deploy.s.sol` applies them by chain id.
- [ ] Decide fee policy (bps + recipient) — router supports it (`setFee`), value TBD.
- [ ] Deploy to a testnet/mainnet per chain and record `VITE_ROUTER_<chainId>` (manual — needs a
  funded key). Tooling is ready and fork-verified.

### M3 — Frontend
- [x] Swap UI, wallet connect, quote card, execute hook
- [ ] ERC-20 allowance check + `approve` flow before `executeSwap`
- [x] Real token list / search — per-chain LI.FI token list (keyless) merged with curated defaults,
  plus paste-any-address resolution via on-chain ERC-20 metadata (`useTokenList`, `TokenSelect`)
- [x] Tx status tracking (pending/confirmed/failed) via `useWaitForTransactionReceipt` (`SwapButton.tsx`)
- [x] Handle backend `502 no quote` and revert reasons in the UI (`lib/errors.ts`)
- [x] Rebuild UI on Tailwind + shadcn/ui; add Tycho/fynd route graph (Framing A)
- [x] Wire the route graph to the backend: add optional `route` to `NormalizedQuote` and project
  fynd's `route.swaps` in `providers/fynd.py` (external providers stay route-less)
- [x] **Token + chain logos:** `TokenBadge` takes each token's `logoURI` (curated + LI.FI wide
  list) instead of monogram-only; `ChainSelect` shows chain logos (LI.FI icons, color-dot fallback).
- [x] **Branding:** provider `fynd` displays as **AlphaForce** (our native Tycho router) via
  `lib/providers.providerLabel` — the backend id stays `fynd` for logic/tests.
- [x] **User-selectable route:** `ProviderPanel` candidates are clickable; the chosen route drives
  the headline, the form's "You receive" (`chosenOutput`), and execution — `minOut` is recomputed
  for the picked route so the on-chain floor matches what's shown.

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

### M6 — Bridge / cross-chain (Phase 3–4)
- [x] Backend `/bridge` endpoint + `BridgeRequest` / `BridgeQuote` / `BridgeResponse` models,
  distinct from swap (cross-chain output can't use the router's balance-delta minOut).
- [x] LI.FI cross-chain adapter (`providers/lifi_bridge.py`) — `fromChain != toChain`, supports
  cross-chain-to-different-token. Live-verified: Base WETH→Arbitrum USDC, Ethereum USDC→BSC USDT,
  Arbitrum USDC→Base USDC (each returns tool, toAmountMin floor, duration, USD gas/fee).
- [x] Bridge solver (`bridge.py`) — bounded parallel race, ranks by `min_amount_out` (LI.FI's
  `toAmountMin`, the provider-enforced floor); source gas and dest output are on different chains,
  so the swap solver's single-chain `net = amount_out − gas_cost` doesn't apply.
- [x] Larger bridge race bound (`BRIDGE_TIMEOUT_MS=6000`) — cross-chain routing is legitimately
  slower than a same-chain swap.
- [x] Frontend Swap|Bridge tab (`App` `ModeTabs`) + `BridgePanel` (dual chain/token selectors,
  live route-details card) + direct-wallet execution (`useExecuteBridge`: approve → send, no router)
  + guardrails: pinned LI.FI-diamond target allowlist (`isTrustedBridgeTarget`), approve only the
  provider's spender, guaranteed-minimum surfaced, LI.FI `scan.li.fi` cross-chain status link.
  Verified in-browser (Ethereum USDC → Arbitrum USDC via Across). Disconnected quotes use a preview
  taker for indicative rates (LI.FI 502s on the zero address); connecting refetches with the real
  taker before execute.
- [ ] Optional 2nd bridge provider (OKX cross-chain) to keep the "race" narrative for bridges.
- [x] Bridges settle through `AggregatorRouter.executeBridge` when a router is configured for the
  source chain (**router mode**), else direct-wallet (**direct mode**). New contract fn + `BridgeParams`
  (no `minOut`/`tokenOut` measured), `MockBridgeTarget`, and 19 unit tests. Backend `lifi_bridge.py`
  sets `fromAddress=router`/`toAddress=user` and quotes the post-fee `bridge_amount` in router mode;
  response carries `router_address`/`bridge_amount`/`fee`. Frontend `useExecuteBridge` approves the
  router and calls `executeBridge` (with a router-address guard), falling back to direct mode.
- [x] Cross-chain live-fork test (`test/fork/BridgeLiveExecution.t.sol` + `run-bridge-live.sh`) —
  deploys a fresh router on a fork of each source chain and runs a REAL `POST /bridge` calldata
  through `executeBridge` (source-leg proof).

**Architecture decision (feeds audit §4/§5/§7) — UPDATED:** bridges may now settle through
`AggregatorRouter.executeBridge` (router mode) instead of direct-wallet. The router still CANNOT
enforce a destination-chain `minOut` — the output never lands on the source chain — so that guarantee
remains *structurally* unenforceable cross-chain; the slippage floor still lives in the bridge's own
calldata (`toAmountMin`), surfaced as `minimum_output`. What router mode DOES add on the source side:
an on-chain trusted-target allowlist (replacing the frontend-only `isTrustedBridgeTarget` check),
custody + reentrancy + approval-reset + dust refunds, and an optional **input-side** protocol fee
(bridges fee the input, since the output is unreachable; swaps fee the output). The fee is taken via
an explicit `bridge_amount` (= the bridge calldata's `fromAmount` = what the router approves/forwards),
with `fee = amountIn − bridgeAmount` **capped at `feeBps`** on-chain — so the approval can never
mismatch the calldata (no fund-loss failure mode; drift only ever fails safe). The prior objection (a
forwarder adds attack surface for a check it can't perform) is accepted as a real trade-off: router
mode trades a little more source-side surface for the allowlist + fee, and is opt-in per chain
(`ROUTER_<id>`); chains without a configured router fall back to direct mode. Same-chain swaps are
unchanged (`executeSwap`); the swap-vs-bridge path is still selected by `from_chain_id == to_chain_id`.

### M7 — Deploy tooling & per-chain allowlist (Phase 5)
- [x] `script/ApprovedTargets.sol` — per-chain registry of the exact settlement `target` +
  allowance `spender` each swap provider returns (fynd / OKX / 0x / Binance / LI.FI same-chain),
  captured live from the running backend on 2026-09-30, EIP-55 checksummed.
- [x] `Deploy.s.sol` deploys `AggregatorRouter` and allowlists that chain's targets automatically
  (selected by `block.chainid`); one command per chain.
- [x] `test/DeployApprovals.t.sol` — every supported chain has a non-empty, zero-free target set
  that approves on a fresh router; unlisted addresses stay disallowed; unsupported chain is empty.
- [x] **Fork dry-run passed** against live mainnet state (keyless public RPC): deploy → allowlist →
  execute a real Uniswap V2 WETH→DAI swap through the router, output ≥ minOut, user paid out
  (`test/fork/ForkExecution.t.sol`). Contracts: **11 tests** (10 + 1 fork).
- [x] `.env.example` documents `VITE_ROUTER_<chainId>`; the frontend reads them per chain.
- [ ] Actual per-chain broadcast + record addresses (manual — needs a funded deployer key).
- [ ] Fee policy value (bps + recipient). (Slither/static-analysis pass already done — see M2.)

---

## Problems & Vulnerability Log

For every major issue, fill all five columns (format per `proj_req.md §2.2`). This table *is* the
raw material for audit-report §5.

| # | Issue | Why AI made the mistake | Why it's problematic | How we fixed it | Evidence fix works |
|---|-------|-------------------------|----------------------|-----------------|--------------------|
| 1 | _e.g. arbitrary `call` target could drain user approvals_ | _example only — replace_ | _drainable funds via `transferFrom` on token target_ | _added owner `approvedTargets` allowlist for target + allowanceTarget_ | _`test_RevertWhen_TargetNotApproved` passes_ |
| 2 | Quote card showed raw gas **units** ("209,454") as "Est. gas" and never displayed `gas_cost_in_token_out` | AI mapped the visible `gas_estimate` field to a "gas" stat without reasoning that gas *units* ≠ gas *cost* | Misleads users on true cost and hides the exact quantity that defines net-output ranking — the project's core ranking rule (`net = amount_out − gas_cost_in_token_out`) | Display `gas_cost_in_token_out` formatted in `token_out` as "Network cost"; keep raw gas units in a tooltip (`ProviderPanel.tsx`) | Panel "Network cost" reconciles: `net_output = expected_output − network cost` for the mock quote |
| 3 | "Racing providers…" loading text flickered over an already-displayed quote every 10s | Loading state was gated on react-query `isFetching`, which is also `true` during background refetches | Distracting flicker that looks broken and periodically hides the live quote | Gate the first-load spinner on `isLoading`; show a subtle "updating" indicator for background refetches (`App.tsx`) | Quote stays stable across the 10s poll; only a small spinner shows during refetch |
| 4 | `executeSwap` could send a transaction to an `undefined` router when `VITE_AGGREGATOR_ROUTER_ADDRESS` is unset | Env var read at module load with no validation or guard | Silent misfire / wasted gas / confusing failure with no user feedback | Validate with viem `isAddress`; expose `isRouterConfigured`; disable the swap button with a "Router not configured" reason (`useExecuteSwap.ts`, `SwapButton.tsx`) | Button disabled and labeled when unset; `execute()` throws a clear error before any RPC call |
| 5 | Candidates list used `key={c.provider}`, risking duplicate React keys | AI assumed provider names are unique within a response | React reconciliation bugs / mis-render if a provider ever returns more than one candidate | Use a composite `key={`${provider}-${index}`}` (`ProviderPanel.tsx`) | No React key warnings; candidates render correctly |
| 6 | `chain_id` was a single global setting; every non-Ethereum swap was priced with Ethereum's gas price, and the on-chain quoter only knew mainnet — so 0x (no self-priced gas) ranked on **gross** output on Arbitrum/Base/BSC | Initial spec assumed one chain; the chain dimension was hardcoded in `config.py` and the `_QUOTER_V2`/`_WETH` maps were seeded with only chain 1 | Violates the project's core net-output ranking rule off mainnet — a costlier route can win on gross, and a mainnet gas price is simply wrong for an L2 | Promoted `chain_id` to a per-request field threaded through all adapters; per-chain RPC selection (`rpc_urls_for`) so an L2 never inherits a mainnet key; extended the quoter/wrapped-native maps to 1/42161/8453 + BSC | `test_config.py::test_rpc_urls_for_other_chain_never_leaks_mainnet_rpc`; per-adapter `*_uses_request_chain_id`; `test_pricing.py::test_token_out_per_wei_is_one_for_wrapped_native_on_all_chains` |
| 7 | OKX cached the ERC-20 approve spender in one instance slot with no chain key; as a reused singleton it would return chain A's spender for every later chain | Cache written under a single-chain design; "stable per chain" was read as "stable, period" | Latent until per-request chain lands, then it hands the wrong allowance target on the 2nd chain queried → failed or unsafe approvals for the app's lifetime | Cache keyed by `chain_id` (`dict[int,str]`); spender fetched once per chain | `test_okx.py::test_okx_uses_request_chain_and_caches_spender_per_chain` (approve fetched 2× for 2 chains; cache holds both keys) |
| 8 | Gas normalization assumed the native token is ETH — the quoter map held only mainnet WETH and OKX/Binance scan for the `ETH`/`WETH` symbol; on BSC gas is BNB, so gas was unpriceable → 0 → gross ranking | Mainnet-centric assumption ("wrapped native == WETH") baked into the gas oracle | Same net-output ranking violation, specific to BSC | Per-chain wrapped-native map (WBNB on 56) + **PancakeSwap V3** QuoterV2 so BNB→token_out is quoted on-chain and gas is normalized for providers that don't self-price it | `test_pricing.py::test_token_out_per_wei_bsc_targets_pancake_quoter` |
| 9 | A single global `aggregator_router_address` was encoded by all five adapters as the custody/sender in provider calldata; per-chain router deployments make that address wrong on every chain but one | One env var for "the router" under a single-chain deployment assumption | Calldata bound to the wrong custody contract on other chains → funds pulled from / approved to the wrong address | `router_address_for(chain_id)` returns the configured router only for its own chain and `""` elsewhere, so other chains safely fall back to the taker; full per-chain map lands in Phase 5 | `test_config.py::test_router_address_only_resolves_for_the_configured_chain` |
| 10 | `fetch_gas_price_wei` cached one global gas price with no chain key; within the 5s TTL, chains queried after the first were served the **first** chain's gas price (mainnet ~1 gwei leaked to Arbitrum/Base, whose real gas is ~0.02 / ~0.006 gwei) | The gas-price cache was written for a single-chain backend, so its TTL slot keyed nothing — there was only ever one chain | Net-output ranking corruption on every chain after the first: an L2 swap priced with ~50–150× too-high gas mis-ranks providers by gas units, and it's silent (no error) | Key the cache by the primary RPC URL, which identifies the chain's endpoint; each chain caches independently | **Found by the live multi-chain smoke test** (identical 3.3633 gwei across ETH/Arb/Base); `test_pricing.py::test_gas_price_cache_is_keyed_by_endpoint`; re-run shows ETH 1.0 / Arb 0.02 / Base 0.006 / BSC 1.0 gwei |
| 11 | **[HIGH] `AggregatorRouter.executeSwap` never refunded leftover native (ETH):** unforwarded `msg.value` (when `p.value < amountIn` on a native-in swap) and any ETH a target refunds were left in the contract — recoverable only by the owner via `rescue`, i.e. lost to the user | The dust-refund logic was written for the ERC20 path only (`if (p.tokenIn != NATIVE)`); the AI mirrored the ERC20 refund but never reasoned about native leftovers or a target sending ETH back mid-swap | Direct, silent user fund loss on every native swap that doesn't forward 100% of `msg.value` or whose target returns change; funds accrue to the router and only the owner can retrieve them | Snapshot `nativeBefore = address(this).balance - msg.value`; after the call, when `tokenOut != NATIVE`, refund `balance - nativeBefore` to the caller (covers both unforwarded value and provider ETH refunds) | `test_NativeIn_RefundsUnforwardedAndProviderRefund` (user net-spends only the ETH the provider consumed; router balance ends 0) |
| 12 | **[MED] Returndata bomb / griefing on the provider call:** `(ok, ret) = target.call(...)` allocated the full returndata on every call and `revert SwapCallFailed(ret)` bubbled it unbounded — an allowlisted-but-buggy/hostile target could return ~100 KB to blow up the caller's gas | AI used the idiomatic high-level `call` + bubble-everything pattern without considering returndata size as an attacker/griefer-controlled input | Gas-griefing / failed-tx cost inflation for users; unbounded memory expansion in the revert path | Replaced with a `memory-safe` assembly call that ignores returndata on success and, on failure, copies at most `MAX_RETURNDATA = 256` bytes before reverting `SwapCallFailed` — enough to stay debuggable, bounded against a bomb | `test_ReturnBomb_IsBounded` (100 KB revert payload trimmed; router revert data < 1 KB and still decodes to `SwapCallFailed`) |
| 13 | **[LOW] `tokenIn == tokenOut` corrupted balance-delta accounting:** with identical in/out tokens, the pulled input inflates the "received" measurement and the two snapshots collide, producing nonsensical refund/`minOut` results | The balance-delta design implicitly assumed distinct in/out tokens; the AI never added the invariant | A malformed/degenerate route could pass `minOut` off the input it just pulled, or strand funds; confusing, unaudited state | Added an explicit `IdenticalTokens` guard at the top of `executeSwap` | `test_RevertWhen_IdenticalTokens` |
| 14 | **[LOW] Approval-drain vector rested solely on the allowlist:** the headline `target == token` + `transferFrom` drain was defended only by the owner allowlist — one bad `setTargetApproval` of a token address would re-open it | The AI documented the vector but relied on a single administrative control with no in-function backstop | Single point of failure for the contract's most catastrophic vector (draining standing user approvals) | Defense-in-depth: reject any swap where `target` or `allowanceTarget == tokenIn`, so a mis-allowlisted token can never be used as the settlement call/spender | `test_RevertWhen_TargetEqualsTokenIn`, `test_RevertWhen_AllowanceTargetEqualsTokenIn` |
| 15 | **[LOW] Zero-amount swaps accepted:** `amountIn == 0` executed a no-op swap (wasted gas, misleading `SwapExecuted` event) | No input-validation guard on `amountIn`; AI assumed callers always pass a positive amount | Junk events pollute the off-chain indexer/audit trail; wasted gas | Added a `ZeroAmount` guard | `test_RevertWhen_ZeroAmount` |
| 16 | **[LOW] Single-step ownership transfer (`Ownable`):** admin rights (allowlist / fee / pause / rescue) could be transferred to a wrong or unreachable address in one irreversible step, permanently bricking governance | AI used plain `Ownable` as the default access-control base | A fat-fingered `transferOwnership` would freeze the allowlist and disable pause/rescue forever | Upgraded to OpenZeppelin `Ownable2Step` (explicit `acceptOwnership` handshake); also replaced `require(string)` reverts with typed custom errors (`FeeTooHigh`, `NativeTransferFailed`) for gas + tooling clarity | `test_Ownable2Step_Handover` (ownership only moves after the new owner accepts) |
| 17 | **[MED-UX] "Max" on a native (ETH/BNB) input spent the entire balance:** the button set the amount to the full native balance, leaving nothing to pay gas, so the wallet rejected the swap/bridge — the user could never swap "everything" | AI wrote a single Max handler (`amount = balance`) that was correct for ERC-20 (gas paid from a separate native balance) but never distinguished the native-input case where the same asset pays both the swap and the gas | Full-balance native swaps are a common user action and they always failed at the wallet with a confusing "insufficient funds for gas" — looks like the app is broken | For native input, Max = `balance − maxFeePerGas × 2_000_000`. **First attempt used `gasPrice × 500_000` and still failed** (MetaMask cancelled with FAILED_WOULD_REVERT): the wallet's affordability check is `gasLimit × maxFeePerGas + value`, but the reserve was priced at *base* gasPrice (maxFeePerGas is ≈2× that) against too few units (no gas-limit buffer), so at a low balance Max was ~2× under-reserved and became unaffordable. Fixed by pricing against the larger of `useEstimateFeesPerGas().maxFeePerGas` (EIP-1559 chains) and `gasPrice` (legacy chains like BSC), with a **3M-unit** budget (gas is cheap on L2s so over-reserving is negligible) and a 5% fallback before fees load; applied identically to swap + bridge across all four chains; ERC-20 still uses the full balance (`SwapForm.tsx`, `BridgePanel.tsx`) | tsc + 12 vitest green; **cross-chain on-chain gas measurement** (fork `cast estimate` of `executeSwap`): Arbitrum ≈300k, Ethereum ≈273k, BSC ≈797k, Base ≈1.25M units — 3M clears even Base + a 1.5× wallet buffer; base-fee vs maxFeePerGas confirmed the old base-price reserve was ~½ the wallet's requirement |
| 19 | **[MED] Bridge tx reverted (MetaMask "FAILED_WOULD_REVERT") when LI.FI routed via Relay:** the bridge race surfaced Relay (`relaydepository`) as the best route, but Relay settles through an off-chain relayer whose quote/signature is valid for only a few seconds; MetaMask Smart Transactions submit to a private relay and re-simulate before inclusion, so by inclusion the Relay deposit was stale and reverted at the source | AI ranked bridges purely by output and never modeled per-bridge quote durability — Relay's higher output hid that its off-chain-signed calldata cannot survive a delayed broadcast, unlike Across which enforces its floor on-chain (`toAmountMin`) with nothing to expire | Best-output route silently fails to execute for any wallet that doesn't broadcast instantly; intermittent and misleading (a fresh-quote fork sim succeeds, so it looks like a wallet bug) | Added `lifi_deny_bridges` (configurable, passed to LI.FI as `denyBridges`) to route around fragile bridges. **Update:** once the native-"Max" gas-reserve bug (row 17) was found and fixed — the main cause of those reverts — the default was set back to empty to **re-enable Relay** (usually ~3% cheaper); the toggle remains for denying it if a delayed-broadcast revert recurs (`config.py`, `lifi_bridge.py`) | Live: with deny set, `/bridge` (Arb→ETH native) routes `across` and `executeBridge` fork sim returns `0x`; with default (empty) it routes `relaydepository` (~3.4% more out) and also fork-sims `0x`; `test_bridge.py::test_lifi_bridge_denies_configured_bridges` + `::test_lifi_bridge_omits_deny_bridges_by_default` |
| 20 | **[HIGH] fynd quotes could never win a native-ETH-input swap:** the adapter substituted WETH for the EIP-7528 native sentinel so Tycho (ERC-20-only routing) could find a pool, but the resulting quote's calldata expected an ERC-20 `transferFrom` (`tx.value: "0"`) — unexecutable through `AggregatorRouter`, which forwards native input as raw `msg.value` and never wraps it first. fynd was excluded from ever being picked as winner on native-input swaps, even when it was objectively the best route | AI (in a prior session) assumed Fynd's hosted `/quote` API needed the project's own EIP-7528 sentinel (`0xEeee...EEeE`) since every other provider adapter accepts it as-is, and worked around Tycho's ERC-20-only pool indexing by substituting WETH without checking what the API's `token_in` field actually expects for native assets | Silently discards the internal router (fynd/AlphaForce) as a candidate for the most common swap case (ETH in), even though net-output ranking is the project's core rule — a fynd route could be strictly better and still never execute | Live-tested the hosted API directly with three `token_in` values: the EIP-7528 sentinel → `no_route_found`/`timeout`; WETH → success but `tx.value: "0"`; plain `address(0)` → success, `tx.value = amount_in`, with a `native_wrapper` route hop (and the sentinel embedded *inside* the returned calldata, confirming the on-chain `TychoRouterV3` does use it internally — just not as the outer JSON request field). Switched the adapter's native-address translation from `WRAPPED_NATIVE` to plain `address(0)` (`providers/fynd.py`); the `filter_settleable` exclusion this bug previously required is no longer needed and was removed | `test_fynd.py::test_fynd_translates_native_sentinel_to_null_address`; live call against the real hosted API (not mocked) confirmed `value == amount_in` for an ETH→USDC quote |
| 21 | **[HIGH] UI reported "Swap confirmed" for a transaction that REVERTED on-chain:** any submitted-then-reverted tx (e.g. `InsufficientOutput` from a 0-bps slippage setting, or `DeadlineExpired`) showed the green success toast; the `"Swap failed on-chain"` branch was unreachable for actual reverts. Same bug on the bridge path, where it claimed "funds are on the way" | AI read wagmi/react-query's `receipt.isSuccess` as "the transaction succeeded" when it means "the receipt query succeeded". Viem's `waitForTransactionReceipt` does not throw on a revert — it resolves with `status: "reverted"` — so `isError` only ever fires when the receipt cannot be fetched at all (RPC failure / replacement), never on a revert. `receipt.data.status` was never read anywhere in the codebase | The user is told their swap succeeded when their funds were never swapped and gas was burned; balances silently disagree with the UI. Worse on the bridge: the user waits indefinitely for a cross-chain delivery that was never dispatched. It also masked every submitted-then-reverted failure during development, making reverts appear to be wallet bugs | Gated the success branch on `receipt.data?.status === "success"` and added `|| receipt.data?.status === "reverted"` to the failure branch, in both `SwapButton.tsx` and `BridgeButton.tsx`; added an explicit "the transaction reverted" description and a `queryClient.invalidateQueries()` on the revert path (a revert still burns gas, so the native balance is stale) | `tsc --noEmit` clean; 12 vitest pass. Reproduced with `slippage_bps: 0`, which sets `minimum_output == expected_output` (`payload.py:23`) so the router's balance-delta check reverts `InsufficientOutput` on any price movement — pre-fix the UI showed "Swap confirmed" beside an explorer link to a failed tx |
| 22 | **[MED] fynd's `address(0)` leaked out of the adapter into route hops, so the route graph rendered EMPTY for every native swap:** the UI showed the AlphaForce route section with an ETH node and a USDC node and nothing between them — no pool nodes, no `native_wrapper` hop, no edges, no split percentages. Introduced by the row-20 fix, which translated the native sentinel on the REQUEST but not on the RESPONSE | AI treated the sentinel mismatch as a request-encoding problem and stopped once the live API returned `status: success`, never checking what the adapter then handed the frontend. The provider contract in CLAUDE.md ("adapters normalize to `NormalizedQuote`") makes the response side the adapter's job too, and nothing failed loudly: the swap price, calldata and `value` were all correct, so only the visualization was wrong | The frontend rebuilds the route by walking hops from the REQUEST's `token_in` (`route-layout.ts`). A first hop keyed under `address(0)` never matches a walk starting at `0xEeee…EEeE`, so zero paths are enumerated and the graph collapses to its two endpoints. It fails silently — the panel still renders, so it reads as "we found a route but can't tell you anything about it", which is precisely the route-transparency claim that distinguishes fynd/Tycho from the opaque-calldata providers | Added `_from_fynd_token` as the inverse of `_to_fynd_token` and applied it when projecting `route.swaps` into `RouteHop`, so address(0) never crosses the adapter boundary; the request path now shares the same helper (`providers/fynd.py`). The frontend also keeps a defensive `normalizeForMatch` in `route-layout.ts` (treats `address(0)` and the sentinel as the same token for path-walking only) as a second line of defense against any future provider leaking the wrong form | `test_fynd_route_hops_use_our_native_sentinel_not_address_zero` — **verified to FAIL on the pre-fix adapter** (AssertionError at the first-hop address) and pass after. Live `/quote` for native ETH→USDC now returns `native_wrapper in=0xEeee…EEeE`, chaining off the request token; 61 backend tests green, ruff clean |
| 23 | **[HIGH] AlphaForce route graph duplicated nodes/split-%s and produced floating orphan nodes on any split route:** three pools fed by the same upstream hop all showed the SAME % (the shared hop's split, not each pool's own); deeper split trees showed `50% / 25% / 12.5% / 6.25%` with a trailing unconnected node; a real 27-hop live route produced 153 nodes / 200 edges with shown-% labels summing to 23.7 instead of 1.0 | `layoutRoute` modeled a split route as "enumerate every simple source→target path, render each as an independent lane" — a different, deeper issue than row 22's address leak (that fix alone doesn't touch this). Real Tycho routes are a DAG with genuine reconvergence (many pools fed by one upstream hop, shared intermediate tokens feeding further splits) — enumerating ALL simple paths through a reconverging DAG duplicates every shared hop once per path that re-uses it, an architecture never stress-tested against a route with more than a trivial 2-3-hop split | Combinatorial blow-up is a correctness bug, not cosmetic: % labels double-count real splits (reads as nonsensical/untrustworthy data to a user doing an audit), and large real routes (confirmed live, 27 hops) silently rendered ~5x too many nodes | Rewrote `layoutRoute` to build nodes and edges ONE-TO-ONE with `route.hops` — no path enumeration at all. Column = topological depth from source; row = inherited from the predecessor hop when free (else next free row in that column); a hop's split % is shown only where its OWN predecessor's out-degree > 1 (the real point of divergence), never inferred from path position. This makes both duplication and orphaned nodes structurally impossible — every hop gets exactly one incoming edge by construction | `route-layout.test.ts::"shows each pool's OWN split instead of duplicating a shared upstream hop's split"`, `::"stays linear instead of exploding combinatorially on a route with DAG reconvergence"`; live repro (real 27-hop route) went from 153 nodes/200 edges (path-enumeration model) to 29 nodes/42 edges (1:1 model), 0 orphans in both |
| 18 | **[MED] Swap tx reverted `DeadlineExpired` (MetaMask "FAILED_WOULD_REVERT"):** the default swap deadline was `now + 600s` (10 min), but the router enforces this absolute deadline and MetaMask Smart Transactions hold the tx in a private relay while the Blockaid "Review alert" adds deliberation — so the build→broadcast window exceeded 10 min and the router reverted | AI picked a conventional 10-min DEX deadline without accounting for the wallet-side delay (Smart Transactions + security-review prompts) between building the tx and it actually landing on-chain; the provider-embedded deadline (OKX ~1h) is far longer, so *our* deadline was the silent binding constraint | Legitimate swaps fail after the user has already paid gas for a reverted tx; intermittent and hard to diagnose (looks like a routing/contract bug, but the sim succeeds with a fresh quote) | Raised the default deadline to `now + 1800s` (30 min) in both the frontend (`App.tsx`) and the backend request model (`models.py`); providers allow ~1h so there is ample headroom, and the value stays user-adjustable in Settings | Live fork sim: `executeSwap` on Arbitrum returns success with a fresh quote but reverts `0x1ab7da6b` (`DeadlineExpired`) with a >10-min-old quote; decoded OKX calldata deadline = `now + ~59 min` vs old router deadline `now + 10 min`, confirming ours was the binding limit; backend 58 pass |
| 24 | **[LOW] Broken pytest collection from orphaned duplicate files:** the canonical `app/simulation.py` was lost, leaving only macOS conflict-copies `app/simulation 2.py` (dead module, imported nowhere) and `tests/test_simulation 2.py` (which `import`s the non-existent `app.simulation`) — so the whole backend test suite failed at collection | A macOS/iCloud filename-conflict (" 2" suffix) copy shadowed and then replaced the real file; the AI-authored simulation feature was left un-wired and un-imported, so the breakage was invisible until a full `pytest` run | A red suite at collection time means CI can't measure coverage or catch regressions at all — the test signal for the whole backend is down, not just one module | Deleted both orphaned files (dead code, not wired into the solver); added `pytest-cov` + `[tool.coverage]` config and filled the coverage gaps (endpoints, config, provider helpers) | `uv run pytest --cov=app` collects and passes 99 tests at **100%** line coverage |
| 25 | **[LOW] No coverage tooling on any stack:** backend, contracts, and frontend had tests but no way to measure line coverage, so untested revert paths / branches / components went unnoticed | Coverage was never set up during initial build; "tests exist" was treated as "tested" | Untested code (e.g. `NativeTransferFailed`, several native-value revert branches, all wallet-glue lib logic) can hide real bugs and can't be audited | Added `pytest-cov` (backend), `forge coverage` scoping (contracts), and `@vitest/coverage-v8` + RTL (frontend); wrote tests for the gaps | Backend **100%**, `AggregatorRouter.sol` **100%** lines/branches, frontend **99.7%** lines |
| 26 | **[MED] A fresh clone could not compile the contracts at all:** `.gitmodules` declared `forge-std` and `openzeppelin-contracts` as submodules and the README told the reader to run `git submodule update --init --recursive`, but `packages/contracts/lib/` was listed in `.gitignore` and no gitlinks were ever committed — so the command was a no-op and `forge build`/`forge test` died on `Source "lib/openzeppelin-contracts/contracts/token/ERC20/IERC20.sol" not found` | The deps were added by cloning them into `lib/` by hand while `lib/` was already gitignored (the standard Foundry layout), so they worked on every machine that had done that once. AI wrote a `.gitmodules` and the matching README step to describe the *intended* state without verifying that the submodules were actually registered in the index — the setup instructions were never executed against a clean clone | Anyone cloning the repo — a grader, a marker, or a new team member — cannot build or test the contracts, and the README's own setup section appears to be wrong. It fails silently: the submodule command exits 0, so the only symptom is a wall of unrelated-looking compiler errors | Removed `packages/contracts/lib/` from `.gitignore` and registered both dependencies as real submodules pinned to upstream release tags (`forge-std` v1.9.4 = `1eea5ba`, `openzeppelin-contracts` v5.1.0 = `69c8def`), so the documented command now does what it says; README states the pinned versions and that `forge build` fails without them | Exported `origin/main` with `git archive` and confirmed `forge test` fails on the missing OZ sources; after the fix, a fresh `git clone --recursive` of the pushed branch builds and runs **58 contract tests green, 1 fork test skipped** with no manual steps |
| 27 | **[LOW] `chains.test.ts` asserted `routerAddressFor(1)` is `undefined`, so the frontend suite failed on any machine with a configured router:** the assertion depended on ambient environment, passing only when `VITE_ROUTER_1` happened to be unset | `RAW_ROUTERS` reads `import.meta.env` once at module load. The sibling test in the same block correctly does `stubEnv` + `resetModules` + re-import, but for the negative case AI assumed "no router configured" was the ambient default rather than something to establish — it wrote the test on a machine with an empty `.env`, where it passed | A test that encodes the author's local environment: green in CI and on a fresh clone, red for every developer who has actually filled in `.env` to run the app. That inverts the signal — the people most likely to be running the app see a spurious failure — and it masks real regressions in router resolution | Made the negative case establish its own state: `vi.stubEnv("VITE_ROUTER_1", "")` + `vi.resetModules()` + dynamic re-import, matching the positive case (`chains.test.ts`) | Ran the frontend suite **both with and without `.env`** present (routers pre-filled vs absent): **133 passed** in both, where pre-fix the configured case failed with `expected '0xfb58…' to be undefined`; `tsc --noEmit` clean |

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
- [x] **fynd chain coverage (live-tested 2026-09-29):** hosted fynd answers on Ethereum / Arbitrum /
  Base but **times out on BSC** (>8s) — Tycho depth/support on BSC is thin, as anticipated. The
  race drops it and the other four providers (OKX / 0x / Binance / LI.FI) cover BSC. No code change
  needed; note for the demo that fynd is effectively ETH/Arb/Base-only. Also, under the real
  `PROVIDER_TIMEOUT_MS=1500` fynd's latency should be re-checked per chain (tuning item above).
- [ ] **Fynd execution path**: Fynd's router pulls input via `transfer_from(sender, …)`. Executing
  *through* our `AggregatorRouter` requires the encoded `sender` to be the router's address and the
  router to hold + approve the input; executing *directly* from the wallet requires `sender` = taker.
  Pick one (config `AGGREGATOR_ROUTER_ADDRESS` selects it in `providers/fynd.py`). OKX/1inch have the
  same custody question. Fork-test whichever path we choose before demo.
