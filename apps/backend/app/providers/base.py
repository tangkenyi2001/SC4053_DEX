"""Provider adapter interface.

A Provider queries one upstream quote source (internal fynd, or an external aggregator API) and
returns a NormalizedQuote. Adapters must NOT swallow errors silently or apply their own timeout —
the solver owns timeout and fallback so the whole race stays bounded. Raise on failure; the solver
turns a raised/timed-out provider into a skipped candidate.
"""

from __future__ import annotations

from abc import ABC, abstractmethod

import httpx

from app.config import Settings
from app.models import BridgeQuote, BridgeRequest, NormalizedQuote, QuoteRequest


class Provider(ABC):
    #: Stable identifier surfaced to the frontend (e.g. "fynd", "okx", "1inch").
    name: str

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self.settings = settings
        self.client = client

    @abstractmethod
    async def get_quote(self, req: QuoteRequest) -> NormalizedQuote:
        """Fetch a quote and normalize it. Raise on any failure."""
        raise NotImplementedError


class BridgeProvider(ABC):
    """A cross-chain quote source. Like Provider, adapters must not swallow errors or apply their
    own timeout — the bridge solver owns timeout and fallback so the race stays bounded."""

    #: Stable identifier surfaced to the frontend (e.g. "lifi").
    name: str

    def __init__(self, settings: Settings, client: httpx.AsyncClient) -> None:
        self.settings = settings
        self.client = client

    @abstractmethod
    async def get_bridge_quote(self, req: BridgeRequest) -> BridgeQuote:
        """Fetch a cross-chain quote and normalize it. Raise on any failure."""
        raise NotImplementedError
