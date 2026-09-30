#!/usr/bin/env bash
# Reproducible proof: for EACH supported source chain, fork it LIVE and run a REAL backend bridge
# quote through AggregatorRouter.executeBridge. No real money — a local fork of chain state.
#
# The fork test deploys a fresh router and allowlists the bridge target, so no pre-deployed router is
# needed. Only the SOURCE leg is exercised on the fork; the destination delivery is out of scope
# (its floor is the bridge's own toAmountMin).
#
# Prereqs: backend running on :8000 (npm run dev:backend), foundry installed, network access.
# Usage:   bash test/fork/run-bridge-live.sh            # all chains
#          BACKEND=http://localhost:8000 bash test/fork/run-bridge-live.sh
set -uo pipefail

export PATH="$PATH:$HOME/.foundry/bin"
BACKEND="${BACKEND:-http://localhost:8000}"

# A well-formed recipient so LI.FI prices the route (the zero address 502s). Direct-mode quoting
# makes it both sender and recipient; the fork test settles from a fresh router regardless.
TAKER="0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"

# Per-chain fork RPC. Free public RPCs often REJECT forge's fork instantiation (connection resets /
# -32603 internal errors) even though plain curl reaches them — set these to reliable endpoints
# (Alchemy/Infura/your node) for chains that fail. Arbitrum's public RPC works out of the box.
RPC_1="${RPC_1:-https://ethereum-rpc.publicnode.com}"
RPC_42161="${RPC_42161:-https://arbitrum-one-rpc.publicnode.com}"
RPC_8453="${RPC_8453:-https://base-rpc.publicnode.com}"
RPC_56="${RPC_56:-https://bsc-rpc.publicnode.com}"

# id | rpc | token_in | token_out | dest_chain | amount_in (smallest units) | label
entries=(
  "1|$RPC_1|0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48|0xaf88d065e77c8cC2239327C5EDb3A432268e5831|42161|100000000|Ethereum USDC -> Arbitrum USDC"
  "42161|$RPC_42161|0xaf88d065e77c8cC2239327C5EDb3A432268e5831|0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913|8453|100000000|Arbitrum USDC -> Base USDC"
  "8453|$RPC_8453|0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913|0xaf88d065e77c8cC2239327C5EDb3A432268e5831|42161|100000000|Base USDC -> Arbitrum USDC"
  "56|$RPC_56|0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d|0xaf88d065e77c8cC2239327C5EDb3A432268e5831|42161|100000000000000000000|BSC USDC -> Arbitrum USDC"
)

pass=0
fail=0
skip=0

for e in "${entries[@]}"; do
  IFS='|' read -r ID RPC TIN TOUT DEST AMT LABEL <<< "$e"
  echo
  echo "==================================================================="
  echo "  $LABEL  (source chain $ID)"
  echo "==================================================================="

  body=$(printf '{"token_in":"%s","token_out":"%s","amount_in":"%s","from_chain_id":%s,"to_chain_id":%s,"slippage_bps":100,"deadline_seconds":1800,"taker":"%s"}' \
    "$TIN" "$TOUT" "$AMT" "$ID" "$DEST" "$TAKER")

  if ! curl -s -m 30 -X POST "$BACKEND/bridge" -H 'Content-Type: application/json' -d "$body" > /tmp/br.json; then
    echo "  SKIP: backend request failed (is it running on $BACKEND ?)"; skip=$((skip+1)); continue
  fi

  # Extract the execution payload; emit env exports, or a SKIP reason on error / no route.
  exports=$(python3 - "$TIN" "$AMT" "$DEST" "$TOUT" <<'PY'
import json, sys
tin, amt, dest, tout = sys.argv[1:5]
try:
    d = json.load(open('/tmp/br.json'))
except Exception as ex:
    print(f"SKIP=1 # bad JSON: {ex}"); sys.exit(0)
if 'target_contract' not in d:
    print(f"SKIP=1 # no route: {d.get('detail', d)}"); sys.exit(0)
if not d.get('router_address'):
    print("SKIP=1 # direct mode (no router configured for this source chain) — set ROUTER_<id> in the backend .env"); sys.exit(0)
w = d.get('winner', {})
print("SKIP=0")
print(f"export ROUTER={d['router_address']}")
print(f"export TOKEN_IN={tin}")
print(f"export TOKEN_OUT={tout}")
print(f"export AMOUNT_IN={amt}")
print(f"export TO_CHAIN={dest}")
print(f"export BRIDGE_AMOUNT={d['bridge_amount']}")
print(f"export TARGET={d['target_contract']}")
print(f"export ALLOWANCE_TARGET={d['allowance_target']}")
print(f"export VALUE={d['value']}")
print(f"export CALLDATA={d['call_data']}")
print(f"# via {w.get('tool')}  router={d['router_address']}  expected_out={d['expected_output']}  min_out={d['minimum_output']}  fee={d.get('fee')}")
PY
)
  eval "$exports"
  echo "$exports" | grep '^#' || true

  if [ "${SKIP:-1}" = "1" ]; then
    echo "  SKIP: $(echo "$exports" | sed -n 's/^SKIP=1 # //p')"; skip=$((skip+1)); continue
  fi

  if RPC_URL="$RPC" forge test --match-contract BridgeLiveExecutionTest -vv; then
    pass=$((pass+1))
  else
    fail=$((fail+1))
  fi
  unset SKIP ROUTER TARGET CALLDATA ALLOWANCE_TARGET VALUE BRIDGE_AMOUNT TOKEN_IN TOKEN_OUT AMOUNT_IN TO_CHAIN
done

echo
echo "==================================================================="
echo "  bridge live: $pass passed, $fail failed, $skip skipped"
echo "==================================================================="
[ "$fail" -eq 0 ]
