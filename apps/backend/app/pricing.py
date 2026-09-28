"""Gas-cost helpers used to denominate gas in the output token.

Net output ranking needs gas cost expressed in ``token_out`` units so it is comparable with the
swap output. That requires (a) the current gas price and (b) a token_out/ETH price.

This module is intentionally small and dependency-light so it is easy to unit test. In production
wire ``get_gas_price_wei`` to the RPC (eth_gasPrice / eth_feeHistory) and ``eth_to_token_out``
to an on-chain or provider price feed. The solver treats a provider-supplied
``gas_cost_in_token_out`` as authoritative when present and only falls back to this module.
"""

from __future__ import annotations


def gas_cost_wei(gas_estimate: int, gas_price_wei: int) -> int:
    """Total gas cost in native wei."""
    return gas_estimate * gas_price_wei


def eth_to_token_out(cost_wei: int, token_out_per_eth: float, token_out_decimals: int) -> int:
    """Convert a native (wei) cost into token_out smallest units.

    ``token_out_per_eth`` is how many whole token_out one whole ETH buys.
    """
    cost_eth = cost_wei / 1e18
    cost_token_out_whole = cost_eth * token_out_per_eth
    return int(cost_token_out_whole * (10**token_out_decimals))


# Placeholder used until a real gas oracle is wired in. Kept as a function so tests can monkeypatch.
def get_gas_price_wei() -> int:
    return 20_000_000_000  # 20 gwei
