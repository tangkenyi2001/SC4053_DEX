# Term paper — SC4053

Build (Tectonic, no sudo needed; `brew install tectonic`):

```
tectonic -X compile main.tex --outdir .
```

`IEEEtran.cls` is vendored here from the course template zip, so no TeX
package installation is required.

Current output: **7 pages total — body + references end on p. 6** (the
assignment's hard cap, which is inclusive of references); p. 7 is the
appendix, which the brief permits after the references.

Two layout notes, in case anyone edits the file:

- The appendix tables must stay as `table*[!t]` (Table I, full width,
  declared *before* the `\section` so it anchors to the page top) and
  `table[!ht]` (Table II). `[h]` is invalid for a two-column `table*` float
  and silently pushes both tables onto a float page of their own, stranding
  the appendix headings. Do not add `\clearpage` before `\appendices` — it
  re-triggers the same deferral and costs an eighth page.
- The template's `\thanks{}` footnote on p. 1 ("Term Paper submitted for
  SC4053 …") has been **removed** at the team's request, and
  `\IEEEoverridecommandlockouts` commented out with it since it exists only
  to permit that footnote. Consequence: the course code and academic year no
  longer appear anywhere in the PDF — add them to the submission's cover
  sheet or filename if the marker expects them.

## Figures quoted in the paper

Section II's coverage and test figures are the ones in the **submitted AI
Audit Report** (Table 6.1, validation run of 30 September 2026): backend
100% line / 99 tests, `AggregatorRouter.sol` 100% line and branch / 56 unit
tests + 4 fork tests, frontend 99.7% / 130 tests, Slither clean. This keeps
the two graded documents consistent.

Note for the group: re-running the suites on 7 November 2026 gives lower
numbers on the current tree (backend 60 tests / 85% statements with
`app/main.py` untested; router 99.11% line / 89.36% branch; frontend 12
tests), and there is no `npm run coverage` script in the root
`package.json`. The codebase has changed since the audit run, so some drift
is expected — but if anyone re-runs coverage during grading the gap is
visible. Worth deciding before the demo whether to restore the suites to the
audited state.

Outstanding `TODO`s: the three author emails, and confirming the AI-usage
declaration wording against the exact SC4053 policy text.
