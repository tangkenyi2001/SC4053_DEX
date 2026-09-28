"""Timeout + fallback: a slow or failing provider must not sink the race."""

from __future__ import annotations

from app.solver import race_quotes, solve
from tests.conftest import SAMPLE_REQUEST, FakeProvider, make_quote


async def test_slow_provider_is_dropped():
    providers = [
        FakeProvider("slow", make_quote("slow", amount_out="9999"), delay=1.0),
        FakeProvider("fast", make_quote("fast", amount_out="1000")),
    ]
    quotes = await race_quotes(providers, SAMPLE_REQUEST, timeout_s=0.05)
    assert [q.provider for q in quotes] == ["fast"]


async def test_failing_provider_is_dropped():
    providers = [
        FakeProvider("broken", error=RuntimeError("upstream 500")),
        FakeProvider("ok", make_quote("ok", amount_out="1000")),
    ]
    quotes = await race_quotes(providers, SAMPLE_REQUEST, timeout_s=1.0)
    assert [q.provider for q in quotes] == ["ok"]


async def test_all_providers_fail_returns_empty():
    providers = [
        FakeProvider("a", error=RuntimeError("boom")),
        FakeProvider("b", delay=1.0, quote=make_quote("b", amount_out="1")),
    ]
    ranked = await solve(providers, SAMPLE_REQUEST, timeout_s=0.05)
    assert ranked == []
