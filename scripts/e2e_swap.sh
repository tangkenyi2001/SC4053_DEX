#!/usr/bin/env bash
# End-to-end swap on a mainnet fork (e.g. a Tenderly Virtual TestNet), no frontend.
#
# Flow: fund taker -> deploy AggregatorRouter -> start backend (with off-chain route simulation on)
#       -> quote -> approve the winning target(s) -> executeSwap -> verify token_out received.
#
# The backend picks the best route that actually settles (SIMULATE_ROUTES=true), so a reverting top
# provider transparently falls back to the next-best route. Routing stays fully off-chain.
#
# Prereqs: foundry (forge/cast), uv, jq, curl, python3.
# Required env:
#   RPC_URL   Fork RPC URL. IMPORTANT: use a fork whose chain id is 1 — providers whose calldata
#             carries an EIP-712/permit auth (e.g. OKX) revert on a mismatched chain id.
# Optional env:
#   PRIVATE_KEY  deployer/taker key (default: the well-known Anvil key; fine on a throwaway fork)
#   TOKEN_IN     default: native ETH sentinel        AMOUNT_IN default: 1 ETH
#   TOKEN_OUT    default: USDC                        SLIPPAGE_BPS default: 50
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

: "${RPC_URL:?Set RPC_URL to your mainnet-fork RPC (chain id must be 1)}"
PRIVATE_KEY="${PRIVATE_KEY:-0xac0974bec39a17e36ba4a6b4d238ff944bafffd8d0e2f2f2c2f37bf7fff2ff80}"

TOKEN_IN="${TOKEN_IN:-0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE}"   # native ETH sentinel
TOKEN_OUT="${TOKEN_OUT:-0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48}" # USDC (6 dp)
AMOUNT_IN="${AMOUNT_IN:-1000000000000000000}"                        # 1 ETH in wei
SLIPPAGE_BPS="${SLIPPAGE_BPS:-50}"

CHAIN_ID="$(cast chain-id --rpc-url "$RPC_URL")"
[ "$CHAIN_ID" = "1" ] || echo "!! WARNING: fork chain id is $CHAIN_ID, not 1 — some providers (OKX) may revert."

TAKER="$(cast wallet address --private-key "$PRIVATE_KEY")"
echo "==> Taker / deployer: $TAKER  (chain $CHAIN_ID)"

echo "==> Funding taker with 100 ETH (tenderly_setBalance)"
curl -s "$RPC_URL" -X POST -H 'content-type: application/json' \
  --data "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tenderly_setBalance\",\"params\":[[\"$TAKER\"],\"0x56BC75E2D63100000\"]}" >/dev/null

echo "==> Deploying AggregatorRouter"
DEPLOY_OUT="$(cd packages/contracts && RPC_URL="$RPC_URL" PRIVATE_KEY="$PRIVATE_KEY" \
  forge script script/Deploy.s.sol --rpc-url "$RPC_URL" --broadcast --slow 2>&1)"
ROUTER="$(echo "$DEPLOY_OUT" | grep -oiE 'deployed at:? *0x[0-9a-fA-F]{40}' | grep -oiE '0x[0-9a-fA-F]{40}' | tail -1)"
[ -n "$ROUTER" ] || { echo "$DEPLOY_OUT"; echo "!! could not parse router address"; exit 1; }
echo "==> Router: $ROUTER"

# Backend with the router wired in + off-chain simulation enabled (providers quote taker=router so
# calldata sends output to the router, which enforces minOut off its own balance delta).
echo "==> Starting backend (uvicorn) on :8000 with SIMULATE_ROUTES=true"
(
  cd apps/backend
  AGGREGATOR_ROUTER_ADDRESS="$ROUTER" RPC_URL="$RPC_URL" SIMULATE_ROUTES=true PROVIDER_TIMEOUT_MS=6000 \
  uv run uvicorn app.main:app --port 8000 >/tmp/sc4053_backend.log 2>&1 &
  echo $! >/tmp/sc4053_backend.pid
)
trap 'kill "$(cat /tmp/sc4053_backend.pid 2>/dev/null)" 2>/dev/null || true' EXIT
echo -n "==> Waiting for /healthz "
for _ in $(seq 1 30); do
  curl -sf http://localhost:8000/healthz >/dev/null 2>&1 && { echo ok; break; }
  echo -n "."; sleep 1
done

echo "==> Requesting quote: $AMOUNT_IN of $TOKEN_IN -> $TOKEN_OUT"
QUOTE="$(curl -s http://localhost:8000/quote -H 'content-type: application/json' --data "{
  \"token_in\":\"$TOKEN_IN\",\"token_out\":\"$TOKEN_OUT\",\"amount_in\":\"$AMOUNT_IN\",
  \"slippage_bps\":$SLIPPAGE_BPS,\"taker\":\"$ROUTER\"}")"
echo "$QUOTE" | jq '{winner:.winner.provider, expected:.expected_output, minimum:.minimum_output,
  target:.target_contract, allowance:.winner.allowance_target,
  candidates:[.candidates[]|{p:.provider,net:.net_output}]}' || { echo "$QUOTE"; exit 1; }

TARGET="$(echo "$QUOTE" | jq -r '.target_contract')"
ALLOWANCE="$(echo "$QUOTE" | jq -r '.winner.allowance_target')"
CALLDATA="$(echo "$QUOTE" | jq -r '.call_data')"
VALUE="$(echo "$QUOTE" | jq -r '.value')"
MINOUT="$(echo "$QUOTE" | jq -r '.minimum_output')"
DEADLINE="$(echo "$QUOTE" | jq -r '.deadline')"

echo "==> Approving target on router"
cast send "$ROUTER" "setTargetApproval(address,bool)" "$TARGET" true --private-key "$PRIVATE_KEY" --rpc-url "$RPC_URL" >/dev/null
ALC="$(printf '%s' "$ALLOWANCE" | tr '[:upper:]' '[:lower:]')"; TLC="$(printf '%s' "$TARGET" | tr '[:upper:]' '[:lower:]')"
if [ -n "$ALLOWANCE" ] && [ "$ALC" != "$TLC" ] && [ "$ALC" != "0x0000000000000000000000000000000000000000" ]; then
  echo "==> Approving allowanceTarget on router"
  cast send "$ROUTER" "setTargetApproval(address,bool)" "$ALLOWANCE" true --private-key "$PRIVATE_KEY" --rpc-url "$RPC_URL" >/dev/null
fi

# ERC-20 input needs the taker to approve the router first (native input does not).
if [ "$(printf '%s' "$TOKEN_IN" | tr '[:upper:]' '[:lower:]')" != "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" ]; then
  echo "==> Approving router to spend token_in"
  cast send "$TOKEN_IN" "approve(address,uint256)" "$ROUTER" "$AMOUNT_IN" --private-key "$PRIVATE_KEY" --rpc-url "$RPC_URL" >/dev/null
fi

BEFORE="$(cast call "$TOKEN_OUT" "balanceOf(address)(uint256)" "$TAKER" --rpc-url "$RPC_URL" | awk '{print $1}')"
echo "==> token_out before: $BEFORE"
echo "==> executeSwap ..."
cast send "$ROUTER" \
  "executeSwap((address,uint256,address,uint256,address,address,bytes,uint256,uint256))" \
  "($TOKEN_IN,$AMOUNT_IN,$TOKEN_OUT,$MINOUT,$TARGET,$ALLOWANCE,$CALLDATA,$VALUE,$DEADLINE)" \
  --value "$VALUE" --private-key "$PRIVATE_KEY" --rpc-url "$RPC_URL" | grep -E '^(status|transactionHash|gasUsed)'

AFTER="$(cast call "$TOKEN_OUT" "balanceOf(address)(uint256)" "$TAKER" --rpc-url "$RPC_URL" | awk '{print $1}')"
echo "==> token_out after:  $AFTER"
echo "==> Received (smallest units): $((AFTER - BEFORE))"
echo "==> Done. Inspect the tx trace in your Tenderly dashboard."
