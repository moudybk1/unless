#!/bin/bash
# Deploys Unless and creates and seeds its markets on Base, sending every transaction with cast or
# forge create so it is estimated on Base's own nodes. The Foundry scripts CreateMarket.s.sol and
# Seed.s.sol cannot be used with the real stock tokens: Foundry first runs a script in its local EVM,
# and Coinbase's stock tokens (one-byte 0xef code) only run on Base nodes.
#
#   script/mainnet.sh core                       deploy the vault, hook and router (Deploy.s.sol)
#   script/mainnet.sh create                     deploy a resolver, create a market, open both pools
#   script/mainnet.sh seed                       add liquidity to both pools of a market
#   script/mainnet.sh status                     a market's state and both pool prices
#   script/mainnet.sh buy                        buy the stock in one outcome (a test trade)
#   script/mainnet.sh resolve                    resolve a price-path market from the feed (YES or NO)
#   script/mainnet.sh withdraw                   remove the wallet's liquidity positions
#   script/mainnet.sh redeem                     redeem the winning side (or merge pairs while open)
#
# Every command: RPC (Base RPC URL) and WALLET (a Foundry keystore name; its password is asked once and
# kept in a temporary file that is deleted on exit). UNLOCKED=0x... replaces WALLET on a local anvil.
# create, seed, status: VAULT, HOOK, ROUTER.
# create: KIND (price or attested), STOCK, STOCK_FEED (or REFERENCE_PRICE, 8 decimals), FREEZE_TIME,
#   DEADLINE (unix seconds). price: optional FEED (default BTC/USD), THRESHOLD (8 decimals, default the
#   feed price x 1.04 rounded to $250), ABOVE (default true). attested: REPORTER.
# seed: MARKET_ID, USDC_AMOUNT (raw, 6 decimals), STOCK_FEED, and optionally STOCK_AMOUNT (raw, 8 decimals;
#   by default the same value in stock at the feed price). It stops
#   when a pool price is more than MAX_DEVIATION_BPS (default 200 = 2%) away from the feed, because
#   seedDualLiquidity adds liquidity at whatever price the pools hold. FORCE=1 skips that check.
#   The transaction then reverts (PriceMoved) if a pool is more than MAX_TICK_MOVE ticks (default 100 = 1%)
#   away from that reading when it is mined.
# buy: MARKET_ID, USDC_AMOUNT (raw), SIDE (yes or no, default yes); takes the quote less 1%.
# resolve: MARKET_ID; it looks back over at most LOOKBACK (240) feed rounds.
# withdraw: TOKEN_IDS ("yesId noId", printed by seed). Minimums are 0, which suits a pool only you fund.
# redeem, buy, resolve, withdraw: VAULT, HOOK, ROUTER as above.
# Optional: USDC, POOL_MANAGER, STATE_VIEW, QUOTER, POSITION_MANAGER (Base mainnet defaults),
#   ETHERSCAN_API_KEY (verifies contracts).
set -euo pipefail
cd "$(dirname "$0")/.."

USDC=${USDC:-0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913}
POOL_MANAGER=${POOL_MANAGER:-0x498581fF718922c3f8e6A244956aF099B2652b2b}
STATE_VIEW=${STATE_VIEW:-0xA3c0c9b65baD0b08107Aa264b0f3dB444b867A71}
QUOTER=${QUOTER:-0xE1A6C5803e3c44368b171BD680c7D32dfc92CA47}
POSITION_MANAGER=${POSITION_MANAGER:-0x7C5f5A4bBd8fD63184577525326123B519429bDc}
BTC_FEED=0x64c911996D3c6aC71f9b455B1E8E7266BcbD848F
KEY_TYPE="(address,address,uint24,int24,address)"

die() { echo "error: $*" >&2; exit 1; }
need() { for v in "$@"; do [ -n "${!v:-}" ] || die "set $v"; done; }
need RPC

# ---- wallet: a keystore with its password asked once, or an unlocked anvil account
if [ -n "${UNLOCKED:-}" ]; then
  WALLET_ARGS=(--unlocked --from "$UNLOCKED")
  FORGE_SCRIPT_WALLET=(--unlocked --sender "$UNLOCKED")
  SENDER=$UNLOCKED
else
  need WALLET
  PASSFILE=$(mktemp)
  chmod 600 "$PASSFILE"
  trap 'rm -f "$PASSFILE"' EXIT
  SENDER=
  for attempt in 1 2 3; do
    IFS= read -r -s -p "Password for keystore '$WALLET': " PW; echo
    printf '%s' "$PW" > "$PASSFILE"
    SENDER=$(cast wallet address --account "$WALLET" --password-file "$PASSFILE" 2>/dev/null) && break
    SENDER=
    echo "that password does not unlock keystore '$WALLET' (try $attempt of 3); nothing was sent."
  done
  unset PW
  [ -n "$SENDER" ] || die "keystore '$WALLET' stays locked; nothing was sent."
  WALLET_ARGS=(--account "$WALLET" --password-file "$PASSFILE")
  FORGE_SCRIPT_WALLET=("${WALLET_ARGS[@]}")
  echo "wallet $SENDER"
fi

send() { # send <to> <signature> [args...]; waits for the receipt and stops unless it says success
  # Sends without waiting, then polls for the receipt: a load-balanced public RPC can answer "not found"
  # for a few seconds after a transaction is mined, which made the waiting form of cast send fail.
  local res hash out=
  res=$(cast send --rpc-url "$RPC" "${WALLET_ARGS[@]}" --async "$@" 2>&1) || die "could not send $2: $res"
  hash=$(grep -oE '0x[0-9a-fA-F]{64}' <<<"$res" | tail -1)
  [ -n "$hash" ] || die "no transaction hash for $2: $res"
  for _ in $(seq 1 30); do
    out=$(cast receipt "$hash" --rpc-url "$RPC" --json 2>/dev/null) && [ -n "$out" ] && break
    out=; sleep 2
  done
  [ -n "$out" ] || die "no receipt for $hash ($2) after 60 seconds; look it up on basescan.org before retrying"
  [ "$(jq -r .status <<<"$out")" = "0x1" ] || die "transaction failed: $2 ($hash)"
  LAST_TX=$hash
  echo "  ok  $2  $hash"
}
call() { cast call --rpc-url "$RPC" "$@"; }
first() { awk '{print $1}'; } # cast prints "123 [1.23e2]"; keep the number
latest_answer() { call "$1" "latestRoundData()(uint80,int256,uint256,uint256,uint80)" | sed -n 2p | first; }
market() { # sets STOCK_ADDR USDC_ADDR STOCK_YES STOCK_NO USDC_YES USDC_NO RESOLVER_ADDR FREEZE DEADLINE_AT STATE
  local t
  t=$(call "$VAULT" "getMarket(uint256)((address,address,address,address,address,address,address,uint64,uint64,uint8))" "$1")
  read -r STOCK_ADDR USDC_ADDR STOCK_YES STOCK_NO USDC_YES USDC_NO RESOLVER_ADDR FREEZE DEADLINE_AT STATE \
    <<<"$(sed -E 's/ \[[^]]*\]//g' <<<"$t" | tr -d '(),')"
  [ "$STOCK_ADDR" != "0x0000000000000000000000000000000000000000" ] || die "no market $1"
}
is0() { # is0 <stock-side token> <usdc-side token> -> 1 when the stock token is currency0 (the lower address)
  local a b
  a=$(tr 'A-F' 'a-f' <<<"$1"); b=$(tr 'A-F' 'a-f' <<<"$2")
  if [[ "$a" < "$b" ]]; then echo 1; else echo 0; fi
}
pool_key() { # pool_key <stock-side token> <usdc-side token> -> "(c0,c1,1500,30,hook)"
  if [ "$(is0 "$1" "$2")" = 1 ]; then echo "($1,$2,1500,30,$HOOK)"; else echo "($2,$1,1500,30,$HOOK)"; fi
}
slot0() { # slot0 <key> -> the pool's "sqrtPriceX96 tick"
  local id
  id=$(cast keccak "$(cast abi-encode "f(address,address,uint24,int24,address)" $(tr -d '()' <<<"$1" | tr ',' ' '))")
  call "$STATE_VIEW" "getSlot0(bytes32)(uint160,int24,uint24,uint24)" "$id" | head -2 | first | tr '\n' ' '
}
usd() { # usd <sqrtPriceX96> <stockIs0> -> USD per share
  python3 -c "import sys; s=int(sys.argv[1]); r=(s/2**96)**2; print(0 if s==0 else (r if sys.argv[2]=='1' else 1/r)*100)" "$1" "$2"
}
pool_price() { # pool_price <key> <stockIs0> -> USD per share from the pool's sqrtPriceX96
  local s
  s=$(slot0 "$1")
  usd "${s%% *}" "$2"
}

core() {
  local args=(--rpc-url "$RPC" "${FORGE_SCRIPT_WALLET[@]}" --broadcast)
  [ -n "${ETHERSCAN_API_KEY:-}" ] && args+=(--verify)
  forge script script/Deploy.s.sol "${args[@]}"
  local run chain
  chain=$(cast chain-id --rpc-url "$RPC")
  run=broadcast/Deploy.s.sol/$chain/run-latest.json
  echo
  echo "deployBlock $(cast to-dec "$(jq -r '.receipts[0].blockNumber' "$run")")"
  jq -r '.transactions[] | select(.contractName != null) | "\(.contractName) \(.contractAddress)"' "$run"
}

create() {
  need VAULT HOOK KIND STOCK FREEZE_TIME DEADLINE
  local price8 resolver ctor src id symbol
  price8=${REFERENCE_PRICE:-}
  [ -n "$price8" ] || { need STOCK_FEED; price8=$(latest_answer "$STOCK_FEED"); }
  symbol=$(call "$STOCK" "symbol()(string)" | tr -d '"')
  echo "market for $symbol, reference price $(python3 -c "print($price8/1e8)") USD"

  if [ "$KIND" = price ]; then
    local feed=${FEED:-$BTC_FEED} threshold=${THRESHOLD:-} above=${ABOVE:-true}
    [ -n "$threshold" ] || threshold=$(python3 -c "import sys; p=int(sys.argv[1])*104//100; s=250*10**8; print((p+s//2)//s*s)" "$(latest_answer "$feed")")
    echo "threshold $(python3 -c "print($threshold/1e8)") USD, above=$above"
    src=src/PriceTouchResolver.sol:PriceTouchResolver
    ctor=("$VAULT" "$feed" "$threshold" "$above" "$(date +%s)" "$DEADLINE")
  elif [ "$KIND" = attested ]; then
    need REPORTER
    src=src/AttestedResolver.sol:AttestedResolver
    ctor=("$VAULT" "$REPORTER" "$DEADLINE")
  else
    die "KIND must be price or attested"
  fi

  # forge prints a compiler line before its JSON; --constructor-args must stay last (it takes every word after it).
  resolver=$(forge create "$src" --rpc-url "$RPC" "${WALLET_ARGS[@]}" --broadcast --json --constructor-args "${ctor[@]}" | sed -n '/^{/,$p' | jq -r .deployedTo)
  [ "$resolver" != null ] && [ -n "$resolver" ] || die "resolver deployment failed"
  echo "  ok  resolver $resolver"
  if [ -n "${ETHERSCAN_API_KEY:-}" ]; then
    forge verify-contract "$resolver" "$src" --rpc-url "$RPC" --guess-constructor-args --watch >/dev/null 2>&1 \
      && echo "  ok  resolver verified" || echo "  --  resolver not verified (retry with forge verify-contract)"
  fi

  send "$VAULT" "createMarket(address,address,address,uint64,uint64)" "$STOCK" "$USDC" "$resolver" "$FREEZE_TIME" "$DEADLINE"
  id=$(call "$VAULT" "marketCount()(uint256)" | first)
  send "$resolver" "init(uint256)" "$id"
  market "$id"
  local yes no
  yes=$(pool_key "$STOCK_YES" "$USDC_YES"); local yes0; yes0=$(is0 "$STOCK_YES" "$USDC_YES")
  no=$(pool_key "$STOCK_NO" "$USDC_NO"); local no0; no0=$(is0 "$STOCK_NO" "$USDC_NO")
  send "$HOOK" "registerPool($KEY_TYPE,uint256,bool)" "$yes" "$id" true
  send "$HOOK" "registerPool($KEY_TYPE,uint256,bool)" "$no" "$id" false
  for k in "$yes:$yes0" "$no:$no0"; do
    local sqrt
    sqrt=$(python3 -c "import math,sys; p=int(sys.argv[1]); s0=sys.argv[2]=='1'; n,d=(p,10**10) if s0 else (10**10,p); print(math.isqrt(n*2**192//d))" "$price8" "${k##*:}")
    send "$POOL_MANAGER" "initialize($KEY_TYPE,uint160)" "${k%:*}" "$sqrt"
  done
  echo
  echo "MARKET_ID $id"
  echo "pools: YES $(pool_price "$yes" "$yes0") USD, NO $(pool_price "$no" "$no0") USD"
  echo "for web/src/lib/deployments/base.json:"
  echo "  {\"id\":$id,\"symbol\":\"$symbol\",\"stock\":\"$STOCK\",\"stockFeed\":\"${STOCK_FEED:-}\",\"resolver\":\"$resolver\",\"resolverKind\":\"$KIND\"}"
}

seed() {
  need VAULT HOOK ROUTER MARKET_ID USDC_AMOUNT
  if [ -z "${STOCK_AMOUNT:-}" ]; then
    need STOCK_FEED
    STOCK_AMOUNT=$(python3 -c "import sys; print(int(sys.argv[1]) * 10**10 // int(sys.argv[2]))" "$USDC_AMOUNT" "$(latest_answer "$STOCK_FEED")")
    echo "STOCK_AMOUNT $STOCK_AMOUNT (the stock worth $USDC_AMOUNT raw USDC at the feed price)"
  fi
  market "$MARKET_ID"
  local yes no yes0 no0 s_yes s_no p_yes p_no t_yes t_no
  yes=$(pool_key "$STOCK_YES" "$USDC_YES"); yes0=$(is0 "$STOCK_YES" "$USDC_YES")
  no=$(pool_key "$STOCK_NO" "$USDC_NO"); no0=$(is0 "$STOCK_NO" "$USDC_NO")
  # One reading per pool: the price checked against the feed here is the tick the router is held to below.
  s_yes=$(slot0 "$yes"); s_no=$(slot0 "$no")
  p_yes=$(usd "${s_yes%% *}" "$yes0"); p_no=$(usd "${s_no%% *}" "$no0")
  read -r _ t_yes <<<"$s_yes"; read -r _ t_no <<<"$s_no"
  echo "market $MARKET_ID pools: YES $p_yes USD (tick $t_yes), NO $p_no USD (tick $t_no)"
  if [ "${FORCE:-0}" != 1 ]; then
    need STOCK_FEED
    local ref
    ref=$(python3 -c "print($(latest_answer "$STOCK_FEED")/1e8)")
    python3 - "$ref" "$p_yes" "$p_no" "${MAX_DEVIATION_BPS:-200}" <<'PY' || die "a pool price is off the feed; check the market page, or FORCE=1"
import sys
ref, y, n, bps = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4])
off = max(abs(y - ref), abs(n - ref)) / ref * 10_000
print(f"feed {ref} USD, largest gap {off:.0f} bps (limit {bps})")
sys.exit(0 if off <= bps else 1)
PY
  fi
  [ "$(call "$STOCK_ADDR" "balanceOf(address)(uint256)" "$SENDER" | first)" -ge "$STOCK_AMOUNT" ] || die "$SENDER holds less than STOCK_AMOUNT of the stock"
  [ "$(call "$USDC_ADDR" "balanceOf(address)(uint256)" "$SENDER" | first)" -ge "$USDC_AMOUNT" ] || die "$SENDER holds less than USDC_AMOUNT of USDC"
  send "$STOCK_ADDR" "approve(address,uint256)" "$ROUTER" "$STOCK_AMOUNT"
  send "$USDC_ADDR" "approve(address,uint256)" "$ROUTER" "$USDC_AMOUNT"
  send "$ROUTER" "seedDualLiquidity(uint256,uint256,uint256,int24,int24,uint24)" "$MARKET_ID" "$STOCK_AMOUNT" "$USDC_AMOUNT" "$t_yes" "$t_no" "${MAX_TICK_MOVE:-100}"
  echo "pools after: YES $(pool_price "$yes" "$yes0") USD, NO $(pool_price "$no" "$no0") USD"
  local topic data
  topic=$(cast keccak "LiquiditySeeded(uint256,address,uint256,uint256)")
  data=$(cast receipt "$LAST_TX" --rpc-url "$RPC" --json | jq -r --arg t "$topic" '.logs[] | select(.topics[0] == $t) | .data')
  echo "positions: TOKEN_IDS=\"$(cast abi-decode "f()(uint256,uint256)" "$data" | first | tr '\n' ' ' | sed 's/ $//')\" (YES, NO)"
}

status() {
  need VAULT HOOK MARKET_ID
  market "$MARKET_ID"
  local yes no yes0 no0
  yes=$(pool_key "$STOCK_YES" "$USDC_YES"); yes0=$(is0 "$STOCK_YES" "$USDC_YES")
  no=$(pool_key "$STOCK_NO" "$USDC_NO"); no0=$(is0 "$STOCK_NO" "$USDC_NO")
  echo "market $MARKET_ID: $(call "$STOCK_ADDR" "symbol()(string)" | tr -d '"') state $STATE (0 open, 1 YES, 2 NO, 3 void)"
  echo "freeze $FREEZE, deadline $DEADLINE_AT, resolver $RESOLVER_ADDR"
  echo "pools: YES $(pool_price "$yes" "$yes0") USD, NO $(pool_price "$no" "$no0") USD"
}

buy() {
  need VAULT HOOK ROUTER MARKET_ID USDC_AMOUNT
  market "$MARKET_ID"
  local on_yes=true stock_side=$STOCK_YES usdc_side=$USDC_YES key zero quote
  [ "${SIDE:-yes}" = no ] && { on_yes=false; stock_side=$STOCK_NO; usdc_side=$USDC_NO; }
  key=$(pool_key "$stock_side" "$usdc_side")
  # The router swaps the outcome's USDC token for its stock token; quote that swap.
  if [ "$(is0 "$stock_side" "$usdc_side")" = 1 ]; then zero=false; else zero=true; fi
  quote=$(call "$QUOTER" "quoteExactInputSingle(($KEY_TYPE,bool,uint128,bytes))(uint256,uint256)" "($key,$zero,$USDC_AMOUNT,0x)" | head -1 | first)
  local min=$(( quote * 99 / 100 ))
  echo "buy $(python3 -c "print($USDC_AMOUNT/1e6)") USDC if ${SIDE:-yes}: quote $(python3 -c "print($quote/1e8)") stock, minimum $(python3 -c "print($min/1e8)")"
  send "$USDC_ADDR" "approve(address,uint256)" "$ROUTER" "$USDC_AMOUNT"
  send "$ROUTER" "buyStockIf(uint256,bool,uint256,uint256,uint256)" "$MARKET_ID" "$on_yes" "$USDC_AMOUNT" "$min" "$(( $(date +%s) + 600 ))"
  echo "holds: $(call "$stock_side" "balanceOf(address)(uint256)" "$SENDER" | first) raw stock-${SIDE:-yes}"
}

resolve() {
  need VAULT MARKET_ID
  market "$MARKET_ID"
  [ "$STATE" = 0 ] || die "market $MARKET_ID is already settled (state $STATE)"
  local feed threshold above start deadline round id answer updated n=0
  feed=$(call "$RESOLVER_ADDR" "feed()(address)")
  threshold=$(call "$RESOLVER_ADDR" "threshold()(int256)" | first)
  above=$(call "$RESOLVER_ADDR" "above()(bool)")
  start=$(call "$RESOLVER_ADDR" "startTime()(uint64)" | first)
  deadline=$(call "$RESOLVER_ADDR" "deadline()(uint64)" | first)
  id=$(call "$feed" "latestRoundData()(uint80,int256,uint256,uint256,uint80)" | head -1 | first)
  while [ "$n" -lt "${LOOKBACK:-240}" ]; do
    round=$(call "$feed" "getRoundData(uint80)(uint80,int256,uint256,uint256,uint80)" "$id" 2>/dev/null) || break
    answer=$(sed -n 2p <<<"$round" | first); updated=$(sed -n 4p <<<"$round" | first)
    [ "$updated" -lt "$start" ] && break
    if [ "$updated" -le "$deadline" ] && [ "$answer" -gt 0 ] && python3 -c "import sys; a,t=int(sys.argv[1]),int(sys.argv[2]); sys.exit(0 if (a>=t if sys.argv[3]=='true' else a<=t) else 1)" "$answer" "$threshold" "$above"; then
      echo "round $id at $(python3 -c "print($answer/1e8)") meets the threshold $(python3 -c "print($threshold/1e8)")"
      send "$RESOLVER_ADDR" "resolveYes(uint80)" "$id"
      return
    fi
    # Chainlink proxy round ids carry the phase above bit 64, past bash arithmetic.
    id=$(python3 -c "import sys; print(int(sys.argv[1]) - 1)" "$id"); n=$(( n + 1 ))
  done
  if [ "$(date +%s)" -ge $(( deadline + 3600 )) ]; then
    send "$RESOLVER_ADDR" "resolveNo()"
  else
    die "no qualifying feed round yet, and NO opens at $(( deadline + 3600 )); try again later"
  fi
}

withdraw() {
  need TOKEN_IDS
  local t liq key c0 c1 dec take unlock
  for t in $TOKEN_IDS; do
    [ "$(tr 'A-F' 'a-f' <<<"$(call "$POSITION_MANAGER" "ownerOf(uint256)(address)" "$t")")" = "$(tr 'A-F' 'a-f' <<<"$SENDER")" ] || die "position $t is not $SENDER's"
    liq=$(call "$POSITION_MANAGER" "getPositionLiquidity(uint256)(uint128)" "$t" | first)
    [ "$liq" = 0 ] && { echo "  --  position $t is empty"; continue; }
    key=$(call "$POSITION_MANAGER" "getPoolAndPositionInfo(uint256)($KEY_TYPE,uint256)" "$t" | head -1)
    read -r c0 c1 _ <<<"$(tr -d '(),' <<<"$key")"
    # DECREASE_LIQUIDITY (0x01) all of it, then TAKE_PAIR (0x11) to this wallet.
    dec=$(cast abi-encode "f(uint256,uint256,uint128,uint128,bytes)" "$t" "$liq" 0 0 0x)
    take=$(cast abi-encode "f(address,address,address)" "$c0" "$c1" "$SENDER")
    unlock=$(cast abi-encode "f(bytes,bytes[])" 0x0111 "[$dec,$take]")
    send "$POSITION_MANAGER" "modifyLiquidities(bytes,uint256)" "$unlock" "$(( $(date +%s) + 600 ))"
  done
}

redeem() {
  need VAULT MARKET_ID
  market "$MARKET_ID"
  bal() { call "$1" "balanceOf(address)(uint256)" "$SENDER" | first; }
  local sy sn uy un
  sy=$(bal "$STOCK_YES"); sn=$(bal "$STOCK_NO"); uy=$(bal "$USDC_YES"); un=$(bal "$USDC_NO")
  echo "holds: stock-YES $sy, stock-NO $sn, USDC-YES $uy, USDC-NO $un (raw)"
  case "$STATE" in
    1) [ "$sy" != 0 ] && send "$VAULT" "redeem(uint256,bool,uint256)" "$MARKET_ID" true "$sy"
       [ "$uy" != 0 ] && send "$VAULT" "redeem(uint256,bool,uint256)" "$MARKET_ID" false "$uy" ;;
    2) [ "$sn" != 0 ] && send "$VAULT" "redeem(uint256,bool,uint256)" "$MARKET_ID" true "$sn"
       [ "$un" != 0 ] && send "$VAULT" "redeem(uint256,bool,uint256)" "$MARKET_ID" false "$un" ;;
    3) for x in "true true $sy" "true false $sn" "false true $uy" "false false $un"; do
         set -- $x; [ "$3" -gt 1 ] && send "$VAULT" "redeemVoid(uint256,bool,bool,uint256)" "$MARKET_ID" "$1" "$2" "$3"
       done ;;
    0) local ps pu
       ps=$(( sy < sn ? sy : sn )); pu=$(( uy < un ? uy : un ))
       [ "$ps" != 0 ] && send "$VAULT" "merge(uint256,bool,uint256)" "$MARKET_ID" true "$ps"
       [ "$pu" != 0 ] && send "$VAULT" "merge(uint256,bool,uint256)" "$MARKET_ID" false "$pu" ;;
  esac
  echo "now holds: $(call "$STOCK_ADDR" "balanceOf(address)(uint256)" "$SENDER" | first) raw stock, $(call "$USDC_ADDR" "balanceOf(address)(uint256)" "$SENDER" | first) raw USDC"
}

# Several commands may follow each other with one password, for example: buy resolve redeem withdraw redeem
[ $# -gt 0 ] || set -- help
for cmd in "$@"; do
case "$cmd" in
  core | create | seed | status | buy | resolve | withdraw | redeem) echo "== $cmd"; "$cmd" ;;
  *) sed -n 2,33p "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
done
