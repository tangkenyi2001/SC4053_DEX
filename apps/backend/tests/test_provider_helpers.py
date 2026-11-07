"""Pure helper branches in the provider adapters: USD->price math and defensive None paths.

These target the error/None branches that the request-shaping tests don't reach, so gas-pricing and
route-projection helpers degrade gracefully instead of raising.
"""

from __future__ import annotations

import httpx
import respx

from app.config import Settings
from app.models import QuoteRequest
from app.providers.binance import BinanceProvider, _pct_to_bps
from app.providers.binance import _token_out_per_wei as binance_price
from app.providers.fynd import _project_route
from app.providers.lifi import _price_impact_bps
from app.providers.lifi import _token_out_per_wei as lifi_price
from app.providers.lifi import _to_int
from app.providers.lifi_bridge import _f, _int_or_none, _sum_usd
from app.providers.okx import _eth_usd
from app.providers.okx import _pct_to_bps as okx_pct_to_bps
from app.providers.okx import _token_out_per_wei as okx_price
from app.providers.zerox import ZeroExProvider

WETH = "0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2"
USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48"


# --- binance helpers --------------------------------------------------------------------------- #

def test_binance_price_from_usd_prices():
    rr = {
        "fromToken": {"symbol": "WETH", "priceUSD": "2000", "decimals": 18},
        "toToken": {"symbol": "USDC", "priceUSD": "1", "decimals": 6},
    }
    # (2000/1) * 10**6 / 1e18
    assert binance_price(rr) == (2000.0 / 1.0) * (10**6) / 1e18


def test_binance_price_none_when_no_eth_side():
    assert binance_price({"fromToken": {"symbol": "DAI"}, "toToken": {"symbol": "USDC"}}) is None


def test_binance_price_none_on_bad_values():
    rr = {"fromToken": {"symbol": "ETH", "priceUSD": "x"}, "toToken": {"symbol": "USDC"}}
    assert binance_price(rr) is None


def test_binance_price_none_on_nonpositive():
    rr = {
        "fromToken": {"symbol": "ETH", "priceUSD": "0", "decimals": 18},
        "toToken": {"symbol": "USDC", "priceUSD": "1", "decimals": 6},
    }
    assert binance_price(rr) is None


def test_binance_pct_to_bps_edges():
    assert _pct_to_bps(None) is None
    assert _pct_to_bps("") is None
    assert _pct_to_bps("bad") is None
    assert _pct_to_bps("0.5") == 50


async def test_binance_raises_when_no_calldata():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    body = {"code": "000000", "data": {"routerResult": {}, "tx": {"to": "", "data": ""}}}
    async with respx.mock:
        respx.get(url__startswith="https://web3.binance.com/build").mock(
            return_value=httpx.Response(200, json=body)
        )
        async with httpx.AsyncClient() as client:
            try:
                await BinanceProvider(Settings(), client).get_quote(req)
                assert False, "expected ValueError"
            except ValueError as e:
                assert "calldata" in str(e)


# --- okx helpers ------------------------------------------------------------------------------- #

def test_okx_eth_usd_reads_eth_side():
    rr = {"fromToken": {"tokenSymbol": "WETH", "tokenUnitPrice": "2000"}}
    assert _eth_usd(rr) == 2000.0


def test_okx_eth_usd_none_without_eth_pair():
    assert _eth_usd({"fromToken": {"tokenSymbol": "DAI"}, "toToken": {"tokenSymbol": "USDC"}}) is None


def test_okx_eth_usd_none_on_bad_price():
    assert _eth_usd({"fromToken": {"tokenSymbol": "ETH"}}) is None  # missing tokenUnitPrice


def test_okx_pct_to_bps_edges():
    assert okx_pct_to_bps(None) is None
    assert okx_pct_to_bps("") is None
    assert okx_pct_to_bps("bad") is None
    assert okx_pct_to_bps("0.04") == 4


def test_okx_price_full_and_none_paths():
    rr = {
        "fromToken": {"tokenSymbol": "ETH", "tokenUnitPrice": "2000"},
        "toToken": {"tokenSymbol": "USDC", "tokenUnitPrice": "1", "decimal": "6"},
    }
    assert okx_price(rr) == (2000.0 / 1.0) * (10**6) / 1e18
    # No ETH side -> eth_usd None -> None
    assert okx_price({"toToken": {"tokenUnitPrice": "1", "decimal": "6"}}) is None
    # Missing toToken price fields -> None
    assert okx_price({"fromToken": {"tokenSymbol": "ETH", "tokenUnitPrice": "2000"}}) is None


# --- lifi helpers ------------------------------------------------------------------------------ #

def test_to_int_parses_hex_dec_and_none():
    assert _to_int(None) == 0
    assert _to_int(255) == 255
    assert _to_int("0xff") == 255
    assert _to_int("42") == 42


def test_lifi_price_full_and_error_paths():
    data = {
        "estimate": {"gasCosts": [{"token": {"priceUSD": "2000"}}]},
        "action": {"toToken": {"priceUSD": "1", "decimals": 18}},
    }
    assert lifi_price(data) == (2000.0 / 1.0) * (10**18) / 1e18
    assert lifi_price({}) is None  # KeyError branch
    bad = {
        "estimate": {"gasCosts": [{"token": {"priceUSD": "0"}}]},
        "action": {"toToken": {"priceUSD": "1", "decimals": 18}},
    }
    assert lifi_price(bad) is None  # eth_usd <= 0


def test_lifi_price_impact_paths():
    assert _price_impact_bps({"fromAmountUSD": "100", "toAmountUSD": "99"}) == 100
    assert _price_impact_bps({}) is None  # missing keys
    assert _price_impact_bps({"fromAmountUSD": "0", "toAmountUSD": "0"}) is None  # from_usd <= 0
    # Output worth more than input clamps to 0 (never negative).
    assert _price_impact_bps({"fromAmountUSD": "100", "toAmountUSD": "101"}) == 0


# --- lifi_bridge helpers ----------------------------------------------------------------------- #

def test_bridge_f_parses_or_none():
    assert _f("1.5") == 1.5
    assert _f(None) is None
    assert _f("bad") is None


def test_bridge_sum_usd_variants():
    assert _sum_usd(None) is None
    assert _sum_usd([]) is None
    assert _sum_usd([{"amountUSD": "1.0"}, {"amountUSD": "2.0"}]) == 3.0
    assert _sum_usd([{"no": "usd"}]) is None  # nothing parseable
    assert _sum_usd(["notadict"]) is None


def test_bridge_int_or_none():
    assert _int_or_none("92") == 92
    assert _int_or_none("92.7") == 92
    assert _int_or_none(None) is None
    assert _int_or_none("bad") is None


# --- zerox ------------------------------------------------------------------------------------- #

async def test_zerox_raises_when_no_transaction():
    req = QuoteRequest(token_in=WETH, token_out=USDC, amount_in="1", slippage_bps=50)
    body = {"liquidityAvailable": True, "buyAmount": "1"}  # no "transaction"
    async with respx.mock:
        respx.get(url__startswith="https://api.0x.org").mock(
            return_value=httpx.Response(200, json=body)
        )
        async with httpx.AsyncClient() as client:
            try:
                await ZeroExProvider(Settings(), client).get_quote(req)
                assert False, "expected ValueError"
            except ValueError as e:
                assert "no transaction" in str(e)


# --- fynd route projection --------------------------------------------------------------------- #

def test_project_route_none_when_no_route_dict():
    assert _project_route({}) is None
    assert _project_route({"route": "notadict"}) is None
    assert _project_route({"route": {"swaps": []}}) is None
    assert _project_route({"route": {"swaps": "notalist"}}) is None


def test_project_route_skips_bad_hops_and_defaults_split():
    order = {
        "route": {
            "swaps": [
                "notadict",
                {"token_in": "0xA", "token_out": "0xB"},  # missing protocol -> skipped
                {"token_in": "0xA", "token_out": "0xB", "protocol": "uniswap_v3", "split": "bad"},
            ]
        }
    }
    route = _project_route(order)
    assert route is not None
    assert len(route.hops) == 1
    assert route.hops[0].split == 1.0  # defaulted when unparseable


def test_project_route_none_when_all_hops_bad():
    order = {"route": {"swaps": [{"token_in": "0xA"}]}}  # missing token_out/protocol
    assert _project_route(order) is None
