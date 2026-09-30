"""filter_executable: only routes with a router-allowlisted target survive (regression: 0x settling
WETH<->ETH via the WETH contract, which isn't allowlisted, must not be offered as the winner)."""

from __future__ import annotations

from app.models import NormalizedQuote
from app.solver import filter_executable

LIFI = "0x1231DEB6f5749EF6cE6943a275A1D3E7486F4EaE"  # allowlisted on every chain
WETH_BASE = "0x4200000000000000000000000000000000000006"  # NOT allowlisted (unwrap target)


def _q(provider: str, target: str) -> NormalizedQuote:
    return NormalizedQuote(
        provider=provider, amount_out="100", gas_estimate=0,
        target_contract=target, call_data="0x", value="0", allowance_target=target,
    )


def test_drops_non_allowlisted_target():
    good = _q("lifi", LIFI)
    bad = _q("0x", WETH_BASE)  # 0x's WETH<->ETH unwrap route — target is the WETH contract
    out = filter_executable([bad, good], 8453)
    assert [q.provider for q in out] == ["lifi"]


def test_passthrough_for_unknown_chain():
    q = _q("x", WETH_BASE)
    assert filter_executable([q], 999_999) == [q]


def test_falls_back_when_none_executable():
    # Never return empty purely from filtering — keep the quotes (the wallet still warns on execute).
    q = _q("x", WETH_BASE)
    assert filter_executable([q], 8453) == [q]
