"""FastAPI endpoints: /healthz, /quote, /bridge happy paths + 502/503 branches (no network).

The lifespan builds provider *objects* (no network) and one httpx client, so it is safe to run under
TestClient. We stub the pricing RPC calls and swap in fake providers so the endpoints exercise their
own ranking/error logic without touching the network.
"""

from __future__ import annotations

import httpx
import pytest
from fastapi.testclient import TestClient

from app import main as main_module
from app.models import BridgeQuote, BridgeRequest
from app.providers.base import BridgeProvider

from .conftest import FakeProvider, make_quote

QUOTE_BODY = {
    "token_in": "0xTokenIn",
    "token_out": "0xTokenOut",
    "amount_in": "1000000000000000000",
    "chain_id": 1,
    "slippage_bps": 50,
    "deadline_seconds": 600,
    "taker": "0xTaker",
}
BRIDGE_BODY = {
    "token_in": "0xTokenIn",
    "token_out": "0xTokenOut",
    "amount_in": "1000000000000000000",
    "from_chain_id": 8453,
    "to_chain_id": 42161,
    "slippage_bps": 50,
    "taker": "0xTaker",
}


async def _fake_gas_price(*_args, **_kwargs) -> int:
    return 1_000_000_000


async def _fake_fallback_price(*_args, **_kwargs) -> float | None:
    return None


class FakeBridgeProvider(BridgeProvider):
    def __init__(self, name: str, quote: BridgeQuote | None = None, error: Exception | None = None):
        self.name = name
        self._quote = quote
        self._error = error

    async def get_bridge_quote(self, req: BridgeRequest) -> BridgeQuote:  # type: ignore[override]
        if self._error is not None:
            raise self._error
        assert self._quote is not None
        return self._quote


def _bq(provider: str, min_out: str) -> BridgeQuote:
    return BridgeQuote(
        provider=provider, tool="x", from_chain_id=8453, to_chain_id=42161,
        amount_out=min_out, min_amount_out=min_out, target_contract="0xTarget",
        call_data="0x", value="0", allowance_target="0xTarget", bridge_amount="1000", fee="0",
    )


@pytest.fixture
def client(monkeypatch):
    # Patch the RPC-bound price fetches so /quote never hits the network.
    monkeypatch.setattr(main_module, "fetch_gas_price_wei", _fake_gas_price)
    monkeypatch.setattr(main_module, "fetch_token_out_per_wei", _fake_fallback_price)
    with TestClient(main_module.app) as c:
        yield c


def test_healthz(client):
    r = client.get("/healthz")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_quote_happy_path_returns_highest_net_winner(client):
    main_module.app.state.providers = [
        FakeProvider("a", make_quote("a", "100", token_out_per_wei=0.0)),
        FakeProvider("b", make_quote("b", "200", token_out_per_wei=0.0)),
    ]
    r = client.post("/quote", json=QUOTE_BODY)
    assert r.status_code == 200
    body = r.json()
    assert body["winner"]["provider"] == "b"  # higher net output ranks first
    assert body["expected_output"] == "200"
    assert len(body["candidates"]) == 2


def test_quote_502_when_no_provider_answers(client):
    main_module.app.state.providers = [FakeProvider("a", error=RuntimeError("down"))]
    r = client.post("/quote", json=QUOTE_BODY)
    assert r.status_code == 502
    assert "No provider" in r.json()["detail"]


def test_bridge_happy_path_returns_winner(client):
    main_module.app.state.bridge_providers = [FakeBridgeProvider("lifi", _bq("lifi", "263000000"))]
    r = client.post("/bridge", json=BRIDGE_BODY)
    assert r.status_code == 200
    body = r.json()
    assert body["winner"]["provider"] == "lifi"
    assert body["minimum_output"] == "263000000"
    assert body["from_chain_id"] == 8453 and body["to_chain_id"] == 42161


def test_bridge_502_when_no_route(client):
    main_module.app.state.bridge_providers = [
        FakeBridgeProvider("lifi", error=RuntimeError("no route"))
    ]
    r = client.post("/bridge", json=BRIDGE_BODY)
    assert r.status_code == 502
    assert "No bridge route" in r.json()["detail"]


def test_bridge_503_when_rate_limited(client):
    resp = httpx.Response(429, request=httpx.Request("GET", "https://li.quest/v1/quote"))
    err = httpx.HTTPStatusError("rate limited", request=resp.request, response=resp)
    main_module.app.state.bridge_providers = [FakeBridgeProvider("lifi", error=err)]
    r = client.post("/bridge", json=BRIDGE_BODY)
    assert r.status_code == 503
    assert "rate-limited" in r.json()["detail"]
