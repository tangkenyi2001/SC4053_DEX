"""Pre-flight route simulation (eth_call via a mocked RPC transport)."""

from __future__ import annotations

import httpx
import pytest

from app.simulation import NATIVE, route_settles
from tests.conftest import make_quote


def _client(handler) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


async def test_returns_true_when_call_succeeds():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x01"})

    async with _client(handler) as client:
        ok = await route_settles(client, "http://rpc", "0xRouter", NATIVE, make_quote("okx", "1000"))
    assert ok is True


async def test_returns_false_when_call_reverts():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"jsonrpc": "2.0", "id": 1, "error": {"code": 3, "message": "execution reverted"}},
        )

    async with _client(handler) as client:
        ok = await route_settles(client, "http://rpc", "0xRouter", NATIVE, make_quote("okx", "1000"))
    assert ok is False


async def test_returns_none_for_erc20_input_without_calling_rpc():
    def handler(request: httpx.Request) -> httpx.Response:  # pragma: no cover - must not run
        raise AssertionError("ERC-20 input should not trigger an RPC call yet")

    async with _client(handler) as client:
        ok = await route_settles(client, "http://rpc", "0xRouter", "0xTokenIn", make_quote("okx", "1000"))
    assert ok is None


async def test_transient_rpc_error_returns_none_not_false():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="upstream unavailable")

    async with _client(handler) as client:
        ok = await route_settles(client, "http://rpc", "0xRouter", NATIVE, make_quote("okx", "1000"))
    assert ok is None


async def test_native_call_overrides_router_balance_and_sends_value():
    captured: dict = {}

    def handler(request: httpx.Request) -> httpx.Response:
        import json

        captured.update(json.loads(request.content))
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": "0x"})

    route = make_quote("okx", "1000")
    route = route.model_copy(update={"value": "1000000000000000000", "target_contract": "0xTarget"})
    async with _client(handler) as client:
        await route_settles(client, "http://rpc", "0xRouter", NATIVE, route)

    call, block, overrides = captured["params"]
    assert call["to"] == "0xTarget"
    assert call["value"] == hex(10**18)
    assert block == "latest"
    # router given at least the call value in its overridden balance
    assert int(overrides["0xRouter"]["balance"], 16) >= 10**18
