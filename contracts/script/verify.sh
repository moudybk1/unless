#!/bin/bash
# Verifies the vault, hook, router and every market's resolver on BaseScan. Constructor arguments are
# read from the chain. Asks for the Etherscan API key (hidden) unless ETHERSCAN_API_KEY is set; it is
# kept in this process only. Safe to run again after new markets: verified contracts are skipped.
#   RPC=... VAULT=... HOOK=... ROUTER=... script/verify.sh        (DRY=1 prints the commands instead)
set -euo pipefail
cd "$(dirname "$0")/.."
: "${RPC:?set RPC}" "${VAULT:?set VAULT}" "${HOOK:?set HOOK}" "${ROUTER:?set ROUTER}"
if [ -z "${ETHERSCAN_API_KEY:-}" ] && [ -z "${DRY:-}" ]; then
  IFS= read -r -s -p "Etherscan API key: " ETHERSCAN_API_KEY; echo
  export ETHERSCAN_API_KEY
fi
CHAIN=$(cast chain-id --rpc-url "$RPC")
call() { cast call --rpc-url "$RPC" "$@" | awk '{print $1}'; } # cast prints "123 [1.23e2]"; keep the number
verify() { # verify <address> <source:Name> <constructor signature> [args...]
  local args
  args=$(cast abi-encode "$3" "${@:4}")
  if [ -n "${DRY:-}" ]; then echo "forge verify-contract $1 $2 --chain $CHAIN --constructor-args $args"; return; fi
  forge verify-contract "$1" "$2" --chain "$CHAIN" --constructor-args "$args" --watch || echo "  --  not verified: $2 at $1"
}

pm=$(call "$HOOK" "poolManager()(address)")
verify "$VAULT" src/ConditionalVault.sol:ConditionalVault "c(address)" "$(call "$VAULT" "owner()(address)")"
verify "$HOOK" src/UnlessGuardHook.sol:UnlessGuardHook "c(address,address,address)" "$pm" "$VAULT" "$(call "$HOOK" "owner()(address)")"
verify "$ROUTER" src/UnlessRouter.sol:UnlessRouter "c(address,address,address,address,address)" \
  "$VAULT" "$HOOK" "$pm" "$(call "$ROUTER" "positionManager()(address)")" "$(call "$ROUTER" "permit2()(address)")"

for id in $(seq 1 "$(call "$VAULT" "marketCount()(uint256)")"); do
  r=$(cast call --rpc-url "$RPC" "$VAULT" "getMarket(uint256)((address,address,address,address,address,address,address,uint64,uint64,uint8))" "$id" | tr -d '(),' | awk '{print $7}')
  # Only the price resolver has a feed; the call reverts on an attested one.
  if feed=$(call "$r" "feed()(address)" 2>/dev/null); then
    verify "$r" src/PriceTouchResolver.sol:PriceTouchResolver "c(address,address,int256,bool,uint64,uint64)" "$VAULT" "$feed" \
      "$(call "$r" "threshold()(int256)")" "$(call "$r" "above()(bool)")" "$(call "$r" "startTime()(uint64)")" "$(call "$r" "deadline()(uint64)")"
  else
    verify "$r" src/AttestedResolver.sol:AttestedResolver "c(address,address,uint64)" "$VAULT" "$(call "$r" "reporter()(address)")" "$(call "$r" "deadline()(uint64)")"
  fi
done
