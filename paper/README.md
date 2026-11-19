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

## Thesis and figures

The paper's thesis is deliberately framed to **assume the implementation is
correct** and analyse the security limitations that are *inherent to the
meta-DEX aggregator architecture* — each a consequence of the design that no
amount of correct coding can close, because each reduces to an open problem
(undecidable calldata validation, bounded on-chain observability, irreducible
off-chain-provider trust, MEV / the safety–liveness deadline trade-off, and
cross-chain non-atomicity). It is **not** a bug postmortem: the earlier draft's
"17 findings / silent fund-loss defect / coverage-didn't-catch-it" narrative and
the per-finding repair-and-test-name framing were removed at the team's request.

Consequently the paper **no longer quotes any coverage or test-count figures**.
The verification point in Section II is made qualitatively ("full coverage and
clean static analysis still cannot establish these properties, because they are
not properties of the code"), so the drift between the submitted AI Audit
Report's 30 Sep 2026 numbers and the current tree is no longer relevant to this
paper. The LI.FI incident figures (~\$8M / \$11.6M, 2024) are external and cited
to two independent analyses.

No outstanding `TODO`s. The AI-usage declaration was kept as written; no
course-specific policy wording was found to check it against.
