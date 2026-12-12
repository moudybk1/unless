# Deploying to Base

Every step here moves real money and is signed by your own wallet. `contracts/script/mainnet.sh` asks for
the keystore password once per command and sends each transaction with `cast` or `forge create`, so
Base's own nodes execute Coinbase's stock tokens. `CreateMarket.s.sol` and `Seed.s.sol` work only with
mock tokens, because Foundry runs a script in its local EVM first and that EVM cannot run the stock
tokens. Run `script/mainnet.sh` with no argument to print its help.

## Before you start

- A deployer wallet in a Foundry keystore. `cast wallet new ~/.foundry/keystores deployer` asks for a
  password and prints the address. This wallet owns the vault and the hook and seeds the pools.
- ETH on Base for gas, plus USDC and each stock token you want to seed. The core, three markets and
  their seeding used under 0.001 ETH in December 2026.
- A reporter address for each attested market. It cannot be changed once the market exists, so prefer a
  multisig.
- An RPC that serves `eth_getLogs`, which the chart, the liquidity positions and the usage page need.
  `https://mainnet.base.org` refused it when tested and `https://base-rpc.publicnode.com` served
  20,000-block ranges.
- An Etherscan API key if you want the contracts verified on BaseScan.

```bash
cd contracts
export RPC=https://base-rpc.publicnode.com WALLET=deployer
```

| Token on Base | Address | Chainlink feed |
| --- | --- | --- |
| MSTRc | `0xb2000000000000000000004884b426556b92883d` | `0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a` |
| NVDAc | `0xb20000000000000000000078ee7ce2fe4908108c` | `0x04689a41629776563E6822F76f2e57D148d28513` |
| TSLAc | `0xb2000000000000000000001e800a7f5189430cd0` | `0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4` |
| BTC/USD | | `0x64c911996D3c6aC71f9b455B1E8E7266BcbD848F` |

## 1. Deploy the core

Run the checks first, then deploy the vault, the hook and the router.

```bash
forge test && (cd ../web && npm test && npm run rehearse:sim)
script/mainnet.sh core
```

The command prints `deployBlock` and the three addresses. Export them as `VAULT`, `HOOK` and `ROUTER`
for the steps below.

## 2. Create a market

`create` deploys a resolver, creates the market, then registers both pools and opens them at the stock's
feed price. It ends by printing the market id and the line to add to the app's `base.json`.

A price-path market resolves from the Chainlink BTC/USD feed. Without `THRESHOLD` it uses the current
feed price times 1.04, rounded to $250.

```bash
KIND=price STOCK=<stock token> STOCK_FEED=<its feed> \
  FREEZE_TIME=<unix seconds> DEADLINE=<unix seconds> script/mainnet.sh create
```

An attested market needs the reporter's address.

```bash
KIND=attested REPORTER=<address> STOCK=<stock token> STOCK_FEED=<its feed> \
  FREEZE_TIME=<unix seconds> DEADLINE=<unix seconds> script/mainnet.sh create
```

## 3. Seed both pools

```bash
MARKET_ID=1 USDC_AMOUNT=7000000 STOCK_FEED=<its feed> script/mainnet.sh seed
```

`USDC_AMOUNT` is in raw units with 6 decimals, so `7000000` puts $7 on each side. The script sizes the
stock from the feed and stops if a pool price is more than 2% away from it. The transaction names the
pool ticks the script read and reverts with `PriceMoved` if a pool is more than 1% away from them when it
is mined. That bound stops a trade placed ahead of the seed from choosing its price.

## 4. Verify on BaseScan

```bash
script/verify.sh
```

It verifies the vault, the hook, the router and every market's resolver, reading the constructor
arguments from the chain. The Etherscan API key is asked for with hidden input unless
`ETHERSCAN_API_KEY` is set. Running it again after new markets skips what is already verified.

## 5. Point the app at the markets

In `web/src/lib/deployments/base.json`, set the vault, hook, router and `deployBlock`, list the market
lines that `create` printed, and put the deployer and every wallet that seeds or tests under `team`. The
app matches each market's copy to it by symbol. Then deploy the app as described in
[Hosting the app](hosting.md) and start the keeper.

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_CHAIN` | `base`, which is the default in a production build |
| `NEXT_PUBLIC_RPC_URL` | A Base RPC URL that serves `eth_getLogs` |
| `NEXT_PUBLIC_BUILDER_CODE` | Optional. A Base Builder Code, added to every transaction |
| `NEXT_PUBLIC_WC_PROJECT_ID` | Optional. Adds WalletConnect to the wallet list |
| `NEXT_PUBLIC_APP_URL` | Optional. The app's own address, such as `https://app.unlesss.fun` |
| `NEXT_PUBLIC_SITE_URL` | Optional. The landing page's address. Set it together with `NEXT_PUBLIC_APP_URL` |

The US geofence reads Cloudflare's `cf-ipcountry` header, or `x-vercel-ip-country` on Vercel.

## Other commands

`script/mainnet.sh` also has `status` for a market's state and pool prices, `buy` for a test trade,
`resolve` for a price-path market, `withdraw` to remove liquidity positions and `redeem`. The variables
each one reads are listed at the top of the script.

## Base Sepolia sandbox

`DeploySandbox.s.sol` deploys the mocks and three markets to Base Sepolia on the real Uniswap v4
deployment there. Anyone can then mint test tokens and push a mock BTC round from the app's test tools.

```bash
cd contracts && forge script script/DeploySandbox.s.sol --rpc-url https://sepolia.base.org --broadcast --account deployer
cp deployments/sepolia.json ../web/src/lib/deployments/sepolia.json
```

Build the app with `NEXT_PUBLIC_CHAIN=sepolia` afterwards. This deployment has been run against a fork
of Base Sepolia and has not been sent to the network itself.
