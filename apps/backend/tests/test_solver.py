"""Ranking + net-output arithmetic."""

from __future__ import annotations

from app.solver import enrich_net_output, rank, select_executable, solve
from tests.conftest import SAMPLE_REQUEST, FakeProvider, make_quote


def test_net_output_subtracts_gas():
    q = make_quote("fynd", amount_out="1000", gas_cost="30")
    enriched = enrich_net_output(q)
    assert enriched.net_output == "970"


def test_net_output_clamped_at_zero():
    q = make_quote("okx", amount_out="10", gas_cost="50")
    enriched = enrich_net_output(q)
    assert enriched.net_output == "0"


def test_uniform_gas_price_applied_via_token_out_per_wei():
    # gas_units x gas_price_wei x token_out_per_wei = 100 x 2 x 0.125 = 25
    q = make_quote("okx", amount_out="1000", gas=100, token_out_per_wei=0.125)
    enriched = enrich_net_output(q, gas_price_wei=2)
    assert enriched.gas_cost_in_token_out == "25"
    assert enriched.net_output == "975"


def test_fallback_price_fills_quotes_without_their_own():
    # A provider (e.g. 0x/Binance) with no token_out_per_wei uses the on-chain fallback price.
    q = make_quote("0x", amount_out="1000", gas=100)  # token_out_per_wei is None
    enriched = enrich_net_output(q, gas_price_wei=2, fallback_token_out_per_wei=0.125)
    assert enriched.gas_cost_in_token_out == "25"  # 100 * 2 * 0.125
    assert enriched.net_output == "975"


def test_same_gas_price_isolates_gas_units():
    # Two providers, same ETH->token_out price, same uniform gas price -> only gas units differ.
    cheap = enrich_net_output(make_quote("fynd", "1000", gas=100, token_out_per_wei=0.1), gas_price_wei=10)
    pricey = enrich_net_output(make_quote("okx", "1000", gas=200, token_out_per_wei=0.1), gas_price_wei=10)
    assert cheap.gas_cost_in_token_out == "100"  # 100*10*0.1
    assert pricey.gas_cost_in_token_out == "200"  # 200*10*0.1
    assert rank([pricey, cheap])[0].provider == "fynd"


def test_ranking_prefers_higher_net_not_gross():
    # okx has the bigger gross output but a much bigger gas cost -> fynd wins on net.
    okx = enrich_net_output(make_quote("okx", amount_out="1010", gas_cost="100"))  # net 910
    fynd = enrich_net_output(make_quote("fynd", amount_out="1000", gas_cost="20"))  # net 980
    ranked = rank([okx, fynd])
    assert [q.provider for q in ranked] == ["fynd", "okx"]


def test_ranking_tiebreak_is_deterministic():
    a = enrich_net_output(make_quote("okx", amount_out="1000"))
    b = enrich_net_output(make_quote("1inch", amount_out="1000"))
    ranked = rank([a, b])
    assert [q.provider for q in ranked] == ["1inch", "okx"]  # alphabetical tie-break


async def test_solve_end_to_end_picks_best_net():
    providers = [
        FakeProvider("okx", make_quote("okx", amount_out="1010", gas_cost="100")),
        FakeProvider("fynd", make_quote("fynd", amount_out="1000", gas_cost="20")),
    ]
    ranked = await solve(providers, SAMPLE_REQUEST, timeout_s=1.0)
    assert ranked[0].provider == "fynd"
    assert ranked[0].net_output == "980"


# --- select_executable: off-chain fallback ---------------------------------


def _verifier(results: dict[str, bool | None]):
    """Build an async verifier returning a preset result per provider name."""

    async def verify(q):
        return results[q.provider]

    return verify


async def test_select_executable_no_verifier_returns_top():
    ranked = [make_quote("okx", "1010"), make_quote("fynd", "1000")]
    assert (await select_executable(ranked, floor=0, verify=None)).provider == "okx"


async def test_select_executable_falls_back_when_top_reverts():
    # okx is best net but reverts in simulation -> fall back to the next route that settles.
    ranked = [make_quote("okx", "1010"), make_quote("fynd", "1000")]
    verify = _verifier({"okx": False, "fynd": True})
    assert (await select_executable(ranked, floor=990, verify=verify)).provider == "fynd"


async def test_select_executable_skips_fallback_below_floor():
    # okx reverts; the only settling route (fynd) is below the user's floor -> not eligible.
    ranked = [make_quote("okx", "1010"), make_quote("fynd", "900")]
    verify = _verifier({"okx": False, "fynd": True})
    # nothing both settles and clears the floor -> best-effort top-ranked route.
    assert (await select_executable(ranked, floor=950, verify=verify)).provider == "okx"


async def test_select_executable_uses_unverified_route():
    # None means "couldn't simulate" (e.g. ERC-20 input) -> treated as usable, not rejected.
    ranked = [make_quote("okx", "1010"), make_quote("fynd", "1000")]
    verify = _verifier({"okx": None})
    assert (await select_executable(ranked, floor=990, verify=verify)).provider == "okx"


async def test_select_executable_verifier_exception_treated_as_usable():
    async def verify(q):
        raise RuntimeError("rpc down")

    ranked = [make_quote("okx", "1010"), make_quote("fynd", "1000")]
    assert (await select_executable(ranked, floor=990, verify=verify)).provider == "okx"
