"""build_providers / build_bridge_providers wire up the expected adapter set (no network)."""

from __future__ import annotations

import httpx

from app.bridge import build_bridge_providers
from app.config import Settings
from app.providers import (
    BinanceProvider,
    FyndProvider,
    LifiProvider,
    OkxProvider,
    ZeroExProvider,
    build_providers,
)
from app.providers.lifi_bridge import LifiBridgeProvider


async def test_build_providers_instantiates_every_adapter():
    async with httpx.AsyncClient() as client:
        providers = build_providers(Settings(), client)
    types = {type(p) for p in providers}
    assert types == {FyndProvider, OkxProvider, ZeroExProvider, BinanceProvider, LifiProvider}


async def test_build_bridge_providers_instantiates_lifi():
    async with httpx.AsyncClient() as client:
        providers = build_bridge_providers(Settings(), client)
    assert [type(p) for p in providers] == [LifiBridgeProvider]
