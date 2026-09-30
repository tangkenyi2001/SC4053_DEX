"""Per-chain config helpers: RPC selection and router-address resolution."""

from __future__ import annotations

from app.config import DEFAULT_RPC_URLS, Settings, get_settings


def test_rpc_urls_for_default_chain_prefers_user_rpc():
    s = Settings(chain_id=1, rpc_url="https://my-keyed-rpc.example/k")
    urls = s.rpc_urls_for(1)
    # User's keyed RPC first, then the chain's keyless public node.
    assert urls[0] == "https://my-keyed-rpc.example/k"
    assert urls[-1] == DEFAULT_RPC_URLS[1]


def test_rpc_urls_for_other_chain_never_leaks_mainnet_rpc():
    # A mainnet-keyed RPC must NOT be used to read Arbitrum/Base/BSC gas.
    s = Settings(chain_id=1, rpc_url="https://eth-only.example/k")
    for chain_id in (42161, 8453, 56):
        urls = s.rpc_urls_for(chain_id)
        assert "eth-only.example" not in " ".join(urls)
        assert urls == [DEFAULT_RPC_URLS[chain_id]]


def test_rpc_urls_for_unknown_chain_is_empty():
    assert Settings(chain_id=1, rpc_url="").rpc_urls_for(999999) == []


def test_router_address_only_resolves_for_the_configured_chain():
    s = Settings(chain_id=1, aggregator_router_address="0xRouterOnMainnet")
    assert s.router_address_for(1) == "0xRouterOnMainnet"
    # No router deployed/known for other chains yet -> empty (adapters fall back to the taker).
    assert s.router_address_for(8453) == ""
    assert s.router_address_for(56) == ""


def test_router_addresses_prefer_per_chain_over_legacy():
    # A per-chain router beats the legacy single-address fallback for the default chain.
    s = Settings(chain_id=1, router_1="0xPerChain", aggregator_router_address="0xLegacy")
    m = s.router_addresses()
    assert m[1] == "0xPerChain"


def test_router_addresses_drops_empty_and_maps_all_chains():
    s = Settings(router_1="0xA", router_42161="0xB", router_8453="", router_56="0xD")
    m = s.router_addresses()
    assert m == {1: "0xA", 42161: "0xB", 56: "0xD"}  # empty 8453 dropped


def test_gas_price_rpc_urls_lists_preferred_then_public():
    s = Settings(rpc_url="https://keyed.example/k", gas_price_rpc_url="https://public.example")
    assert s.gas_price_rpc_urls == ["https://keyed.example/k", "https://public.example"]


def test_timeout_properties_convert_ms_to_seconds():
    s = Settings(provider_timeout_ms=1500, bridge_timeout_ms=6000)
    assert s.provider_timeout_s == 1.5
    assert s.bridge_timeout_s == 6.0


def test_cors_origins_splits_and_strips():
    s = Settings(allowed_origins="http://a.com, http://b.com ,")
    assert s.cors_origins == ["http://a.com", "http://b.com"]


def test_fynd_chain_maps_known_and_defaults_to_ethereum():
    assert Settings(chain_id=56).fynd_chain == "bsc"
    assert Settings(chain_id=999999).fynd_chain == "ethereum"


def test_get_settings_is_cached():
    assert get_settings() is get_settings()
