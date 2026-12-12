#!/bin/sh
# Local test chain for Unless: a fork of Base mainnet (real Uniswap v4) with mock tokens and feeds.
# Starts anvil, deploys the contracts and three seeded markets, and points the web app at them.
# No real money is involved. Leave it running; Ctrl+C stops the chain.
set -e
cd "$(dirname "$0")"
RPC=http://127.0.0.1:8545

if cast chain-id --rpc-url $RPC >/dev/null 2>&1; then
  echo "Port 8545 is already in use. Stop the other chain first." >&2
  exit 1
fi

# --block-time 2 mines a block every 2 seconds like Base, so the chain clock (and the hook's
# 15-minute average behind the gap figure) keeps moving between trades.
anvil --fork-url "${BASE_RPC_URL:-https://mainnet.base.org}" --chain-id 31337 --block-time 2 --silent &
ANVIL=$!
trap 'kill $ANVIL 2>/dev/null' EXIT INT TERM
until cast chain-id --rpc-url $RPC >/dev/null 2>&1; do
  kill -0 $ANVIL 2>/dev/null || { echo "anvil failed to start" >&2; exit 1; }
  sleep 0.5
done

echo "Chain is up. Deploying Unless (about a minute)..."
(cd contracts && forge script script/DeploySandbox.s.sol --rpc-url $RPC --broadcast --unlocked \
  --sender 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266)
cp contracts/deployments/local.json web/src/lib/deployments/local.json

echo
echo "Sandbox ready. In another terminal: cd web && npm run dev, then open http://localhost:3000"
wait $ANVIL
