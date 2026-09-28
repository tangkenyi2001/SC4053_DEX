# Backend — Meta-DEX Aggregator engine (FastAPI)

Parallel provider race + net-output solver. Selects the best provider (fynd / OKX / 1inch) and
returns their `targetContract` + `calldata` for the frontend to execute via our on-chain router.

Managed with [uv](https://docs.astral.sh/uv/). uv fetches the pinned Python
(`.python-version` → 3.11), creates `.venv`, and resolves deps to `uv.lock`.

## Setup

```bash
uv sync           # creates .venv + installs deps (incl. the dev group)
```

## Run

```bash
uv run uvicorn app.main:app --reload --port 8000
# POST http://localhost:8000/quote   |   GET http://localhost:8000/healthz
# Interactive docs: http://localhost:8000/docs
```

## Test

```bash
uv run pytest            # all
uv run pytest tests/test_solver.py::test_ranking_prefers_higher_net_not_gross   # a single test
```

Adding a dependency: `uv add httpx` (runtime) or `uv add --dev respx` (dev group).

## Layout

| Path | Responsibility |
| --- | --- |
| `app/main.py` | FastAPI app, CORS, `/quote` + `/healthz` |
| `app/models.py` | Pydantic request/response models (amounts are integer **strings**) |
| `app/providers/` | Adapter per source (`base`, `fynd`, `okx`, `oneinch`) |
| `app/solver.py` | `race_quotes` (parallel + timeout) → `enrich_net_output` → `rank` |
| `app/payload.py` | Slippage → `minimum_output`, deadline, response assembly |
| `app/pricing.py` | Gas-cost-in-token-out helpers (wire to a real gas oracle) |
| `app/config.py` | Settings from the repo-root `.env` |

## Adding a provider

Subclass `Provider` in `app/providers/`, normalize the upstream quote to `NormalizedQuote`, and
add it to `build_providers` in `app/providers/__init__.py`. Do **not** catch errors or add a
timeout inside the adapter — the solver owns both so the race stays bounded.
