"""Per-chain config helpers: RPC selection and router-address resolution."""

from __future__ import annotations

from app.config import DEFAULT_RPC_URLS, Settings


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
