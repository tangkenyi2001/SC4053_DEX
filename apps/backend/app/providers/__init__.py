"""Provider adapters. Each adapter turns one upstream quote source into a NormalizedQuote."""

from __future__ import annotations

import httpx

from app.config import Settings

from .base import Provider
from .fynd import FyndProvider
from .oneinch import OneInchProvider
from .okx import OkxProvider


def build_providers(settings: Settings, client: httpx.AsyncClient) -> list[Provider]:
    """Instantiate every configured provider. Extend this list to add sources."""
    return [
        FyndProvider(settings, client),
        OkxProvider(settings, client),
        OneInchProvider(settings, client),
    ]


__all__ = [
    "Provider",
    "FyndProvider",
    "OkxProvider",
    "OneInchProvider",
    "build_providers",
]
