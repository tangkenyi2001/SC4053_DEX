"""Provider adapters. Each adapter turns one upstream quote source into a NormalizedQuote."""

from __future__ import annotations

import httpx

from app.config import Settings

from .base import Provider
from .binance import BinanceProvider
from .fynd import FyndProvider
from .lifi import LifiProvider
from .okx import OkxProvider
from .zerox import ZeroExProvider


def build_providers(settings: Settings, client: httpx.AsyncClient) -> list[Provider]:
    """Instantiate every configured provider. Extend this list to add sources."""
    return [
        FyndProvider(settings, client),
        OkxProvider(settings, client),
        ZeroExProvider(settings, client),
        BinanceProvider(settings, client),
        LifiProvider(settings, client),
    ]


__all__ = [
    "Provider",
    "FyndProvider",
    "OkxProvider",
    "ZeroExProvider",
    "BinanceProvider",
    "LifiProvider",
    "build_providers",
]
