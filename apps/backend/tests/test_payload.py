"""Slippage / minimum-output math and response assembly."""

from __future__ import annotations

import pytest

from app.payload import apply_slippage, build_response
from tests.conftest import SAMPLE_REQUEST, make_quote


def test_apply_slippage_50_bps():
    # 0.5% of 1_000_000 = 5_000 -> min 995_000
    assert apply_slippage(1_000_000, 50) == 995_000


def test_apply_slippage_zero_is_identity():
    assert apply_slippage(1_000_000, 0) == 1_000_000


def test_apply_slippage_floors():
    # 1% of 1001 = 10.01 -> floored min output
    assert apply_slippage(1001, 100) == 990


def test_apply_slippage_rejects_out_of_range():
    with pytest.raises(ValueError):
        apply_slippage(1000, 10_001)


def test_build_response_sets_minimum_and_deadline():
    winner = make_quote("fynd", amount_out="1000000")
    resp = build_response(winner=winner, candidates=[winner], req=SAMPLE_REQUEST, now=1_000_000)
    assert resp.expected_output == "1000000"
    assert resp.minimum_output == "995000"  # 50 bps
    assert resp.deadline == 1_000_000 + SAMPLE_REQUEST.deadline_seconds
    assert resp.target_contract == winner.target_contract
