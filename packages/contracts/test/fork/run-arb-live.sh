#!/usr/bin/env bash
# Reproducible proof: fork LIVE Arbitrum and run a REAL backend quote through the
# deployed AggregatorRouter. No real money — a local fork of Arbitrum state.
#
# Prereqs: backend running on :8000 (npm run dev:backend), foundry installed.
# Usage:   bash test/fork/run-arb-live.sh
set -euo pipefail

export PATH="$PATH:$HOME/.foundry/bin"

ROUTER=0xfb589513640bfD15E5ED5AB01c2759A53cBd1BF1
WETH=0x82aF49447D8a07e3bd95BD0d56f35241523fBab1   # WETH on Arbitrum
USDC=0xaf88d065e77c8cC2239327C5EDb3A432268e5831   # native USDC on Arbitrum

echo "STEP 1 — ask the backend for a REAL Arbitrum quote (0.01 WETH -> USDC, taker = the router)"
curl -s -m 25 -X POST http://localhost:8000/quote -H 'Content-Type: application/json' -d "{
  \"token_in\":\"$WETH\",\"token_out\":\"$USDC\",\"amount_in\":\"10000000000000000\",
  \"slippage_bps\":100,\"deadline_seconds\":1800,\"chain_id\":42161,\"taker\":\"$ROUTER\"}" > /tmp/arbq.json

python3 - <<'PY'
import json
d=json.load(open('/tmp/arbq.json')); w=d['winner']
print("  winner provider :", w['provider'])
print("  target contract :", d['target_contract'], "(one of the 6 allowlisted on the router)")
print("  expected out    :", int(d['expected_output'])/1e6, "USDC")
print("  minimum out     :", int(d['minimum_output'])/1e6, "USDC")
print("  calldata length :", (len(d['call_data'])-2)//2, "bytes of real swap instructions")
PY

echo
echo "STEP 2 — feed that quote into a fork test that runs it through the DEPLOYED router"
eval "$(python3 - <<'PY'
import json
d=json.load(open('/tmp/arbq.json')); w=d['winner']
print("export ROUTER=0xfb589513640bfD15E5ED5AB01c2759A53cBd1BF1")
print("export TOKEN_IN=0x82aF49447D8a07e3bd95BD0d56f35241523fBab1")
print("export TOKEN_OUT=0xaf88d065e77c8cC2239327C5EDb3A432268e5831")
print("export AMOUNT_IN=10000000000000000")
print(f"export MIN_OUT={d['minimum_output']}")
print(f"export TARGET={d['target_contract']}")
print(f"export ALLOWANCE_TARGET={w['allowance_target']}")
print(f"export VALUE={d['value']}")
print(f"export CALLDATA={d['call_data']}")
PY
)"
export RPC_URL=https://arb1.arbitrum.io/rpc

forge test --match-contract ArbLiveExecutionTest -vvv
