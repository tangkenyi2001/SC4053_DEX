# AI Audit Report (LaTeX)

The **AI Audit Report** for the SC4053 Meta-DEX Aggregator project, required alongside
the code submission (see `../docs/proj_req.md §2`). Formatting is adapted from the NTU
CCDS FYP template (`ntu.tex`).

## Prerequisites

- A TeX distribution with **pdflatex**, **latexmk**, and **biber** (MacTeX / TeX Live full).
- The `newtxtext` / `newtxmath` fonts and `biblatex` (both ship with a full TeX Live).

Check they're installed:

```bash
which pdflatex latexmk biber
```

## Building

```bash
make pdf      # one-shot build -> main.pdf
make watch    # rebuild automatically on every save
make clean    # remove build artifacts (aux, log, toc, bbl, ...)
```

`latexmk` runs pdflatex and biber the right number of times on its own. If you don't have
`make`, run `latexmk -pdf main.tex` directly.

## File layout

`main.tex` is the root. It sets the document metadata and `\input`s the front matter and
one file per chapter — edit the small files, not `main.tex`.

| File | Contents |
| --- | --- |
| `main.tex` | Root: packages, metadata, document order. Change title/authors here. |
| `cover.tex`, `title.tex` | Cover and inner title pages |
| `abstract.tex`, `acknowledgements.tex` | Front matter |
| `01_specification.tex` | 1. Initial Specification & System Scope |
| `02_methodology.tex` | 2. Development Methodology & AI Tooling Infrastructure |
| `03_prompt_logs.tex` | 3. Specification Engineering & Prompt Logs |
| `04_architecture.tex` | 4. AI-Generated Architecture |
| `05_problems.tex` | 5. Problems Discovered & Vulnerability Analysis |
| `06_validation.tex` | 6. Validation Process & Testing Strategy |
| `07_improvements.tex` | 7. Improvements & Refinements |
| `08_lessons.tex` | 8. Lessons Learned |
| `bib.bib` | Bibliography entries (BibLaTeX / IEEE style) |
| `figures/` | Images referenced with `\includegraphics` |

The eight numbered chapters map one-to-one to the required sections in
`../docs/proj_req.md §2.1`. Section 5 also follows the four-part major-issue breakdown
from §2.2 and is populated from the Problems & Vulnerability Log in
`../docs/BACKLOG.md`.

## How to contribute

1. **Pick a chapter file** and replace its `TODO` placeholders. Keep edits scoped to one
   file per topic so we don't collide.
2. **Fill your name and matriculation number** in `title.tex` (and the team list on the
   cover) — leave others' entries alone.
3. **Section 5 is driven by `../docs/BACKLOG.md`.** When you fix a bug or vulnerability,
   log it there first (the five-column table), then mirror it into `05_problems.tex`. The
   backlog is the source of truth.
4. **Figures:** put images in `figures/` and reference them with a relative path, e.g.
   `\includegraphics[width=0.9\textwidth]{figures/architecture.png}`. Prefer PDF/PNG.
5. **References:** add a BibTeX entry to `bib.bib` and cite it with `\cite{key}`. `main.tex`
   has `\nocite{*}`, so every entry is listed even if not yet cited — remove that line once
   real citations exist if you want an exact reference list.
6. **Build before you commit.** Run `make pdf` and make sure it compiles with no errors,
   then commit your `.tex` changes. Do **not** commit build artifacts — `.gitignore`
   already excludes them. Decide as a team whether to commit `main.pdf`.
7. **Conventions:**
   - One sentence per line (or per clause) keeps git diffs readable and merges clean.
   - Code/JSON goes in `lstlisting` (the `apirequest` style is preloaded).
   - Token amounts are integer strings in smallest units — keep that wording consistent
     with the rest of the project.

## Troubleshooting

- **`Undefined control sequence` / missing package** — install the full TeX Live, or the
  named package via `tlmgr install <pkg>`.
- **Bibliography not updating** — run `make clean` then `make pdf` to force a fresh biber run.
- **Stale output after big changes** — `make clean` clears all intermediate files.
