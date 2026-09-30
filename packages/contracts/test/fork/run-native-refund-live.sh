#!/usr/bin/env bash
# Produce a REAL proof transaction for Log #11 (native-ETH refund): a native-ETH-in swap through
# the DEPLOYED Base AggregatorRouter with a deliberate overpay, so the router refunds the
# unforwarded ETH to you — visible as an internal transaction on BaseScan.
#
# It SIMULATES first (free). It only spends real money when you pass `broadcast`.
#
# Prereqs:
#   - backend running on :8000 that can quote native-in (npm run dev:backend; 0x/LI.FI key helps)
#   - foundry installed
#   - a funded Base wallet (a burner with a few cents of ETH is plenty)
#   - export PRIVATE_KEY=0x...        # KEEP SECRET — never paste it into chat
#   - optional: export BASE_RPC=https://mainnet.base.org  (default below)
#
# Usage:
#   bash test/fork/run-native-refund-live.sh            # simulate only (free)
#   bash test/fork/run-native-refund-live.sh broadcast  # send the real tx (~pennies of gas)
set -euo pipefail
export PATH="$PATH:$HOME/.foundry/bin"

ROUTER=0xfB589513640bfD15E5ED5AB01c2759A53cBD1BF1
NATIVE=0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE
USDC=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913        # native USDC on Base
AMOUNT_IN=200000000000000                              # 0.0002 ETH to swap
EXTRA_WEI=50000000000000                               # 0.00005 ETH deliberate leftover (refunded)
BASE_RPC=${BASE_RPC:-https://mainnet.base.org}

: "${PRIVATE_KEY:?export PRIVATE_KEY=0x... (a funded Base burner wallet) first}"

echo "STEP 1 — native-in quote from the backend (0.0002 ETH -> USDC on Base, taker = the router)"
curl -s -m 25 -X POST http://localhost:8000/quote -H 'Content-Type: application/json' -d "{
  \"token_in\":\"$NATIVE\",\"token_out\":\"$USDC\",\"amount_in\":\"$AMOUNT_IN\",
  \"slippage_bps\":100,\"deadline_seconds\":1800,\"chain_id\":8453,\"taker\":\"$ROUTER\"}" > /tmp/nativeq.json

eval "$(python3 - <<'PY'
import json
d = json.load(open('/tmp/nativeq.json'))
w = d['winner']
print(f"export TARGET={d['target_contract']}")
print(f"export CALLDATA={d['call_data']}")
print(f"export VALUE={d['value']}")
print(f"export MIN_OUT={d['minimum_output']}")
print(f"echo '  winner={w['provider']} expected_out={int(d['expected_output'])/1e6} USDC value={d['value']} wei'")
PY
)"
echo "  target        : $TARGET"
echo "  overpay        : EXTRA_WEI=$EXTRA_WEI wei will be refunded by the Log #11 branch"

# Safety: refuse if the winning target isn't allowlisted on the router (would only revert + burn gas)
APPROVED=$(cast call "$ROUTER" "approvedTargets(address)(bool)" "$TARGET" --rpc-url "$BASE_RPC")
if [ "$APPROVED" != "true" ]; then
  echo "ABORT: winning target $TARGET is NOT allowlisted on the router." >&2
  echo "       Re-run (a different provider may win) or add it via setTargetApproval first." >&2
  exit 1
fi

export ROUTER TOKEN_OUT="$USDC" VALUE MIN_OUT TARGET CALLDATA EXTRA_WEI

if [ "${1:-}" = "broadcast" ]; then
  echo "STEP 2 — BROADCASTING the real tx to Base (gas only, ~a fraction of a cent)"
  forge script script/ProveNativeRefund.s.sol:ProveNativeRefund \
    --rpc-url "$BASE_RPC" --broadcast -vvv
  echo
  echo "Done. Copy the 'Hash:' from the broadcast output and open it on https://basescan.org —"
  echo "check Internal Transactions for a $EXTRA_WEI-wei transfer from the router back to you."
else
  echo "STEP 2 — SIMULATION only (free). Re-run with 'broadcast' to send it for real."
  forge script script/ProveNativeRefund.s.sol:ProveNativeRefund \
    --rpc-url "$BASE_RPC" -vvv
fi
