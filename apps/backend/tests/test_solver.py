"""Ranking + net-output arithmetic."""

from __future__ import annotations

from app.solver import enrich_net_output, rank, solve
from tests.conftest import SAMPLE_REQUEST, FakeProvider, make_quote


def test_net_output_subtracts_gas():
    q = make_quote("fynd", amount_out="1000", gas_cost="30")
    enriched = enrich_net_output(q)
    assert enriched.net_output == "970"


def test_net_output_clamped_at_zero():
    q = make_quote("okx", amount_out="10", gas_cost="50")
    enriched = enrich_net_output(q)
    assert enriched.net_output == "0"


def test_gas_cost_fn_used_when_provider_gives_zero():
    q = make_quote("okx", amount_out="1000", gas_cost="0")
    enriched = enrich_net_output(q, gas_cost_fn=lambda _q: 25)
    assert enriched.gas_cost_in_token_out == "25"
    assert enriched.net_output == "975"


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
