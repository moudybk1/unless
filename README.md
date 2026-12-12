# Unless

Unless is a conditional stock market on Base. For one event it prices a tokenized stock twice, once for
the case where the event happens and once for the case where it does not, and it lets you buy the stock
in only one of those cases.

You can try it at [unlesss.fun](https://unlesss.fun), where three markets are live on Base mainnet. The
contracts are unaudited and the pools are small, so treat it as a working prototype.

The trading pages are closed to visitors in the United States, so the screenshots below show them.

![The trade form for buying MSTRc only if YES, with what you hold under each outcome](docs/img/trade.png)

| The three live markets | One market |
| --- | --- |
| ![The markets list with a YES and a NO price for each stock](docs/img/markets.png) | ![The MSTRc market page](docs/img/market.png) |

## How it works

Every market asks one yes-or-no question and holds one stock token. Market 1 asks whether the Chainlink
BTC/USD feed records a price at or above $49,750 before the deadline, and its stock is MSTRc.

1. **Split.** The vault takes collateral, which is either the stock token or USDC, and mints the same
   amount of a YES token and a NO token for it. While the market is open, a YES and NO pair merges back
   into the collateral 1:1.
2. **Two pools.** Each market has two Uniswap v4 pools under one hook. The YES pool trades YES stock
   against YES USDC and the NO pool does the same with the NO tokens, so each pool holds the stock's
   price in one outcome. The gap between the two prices shows how much the market thinks the event
   matters to the stock.
3. **Conditional buy.** `buyStockIf` splits your USDC and swaps one side of it for that side's stock in
   a single transaction. You are left holding the stock in the outcome you chose and your USDC in the
   other, so if the event goes the other way you redeem that USDC in full.
4. **Resolution.** A resolver contract sets the outcome once. The winning side's tokens then redeem 1:1
   for the collateral and the losing side's tokens are worth nothing.

Trading stops at each market's freeze time. From then on the hook refuses swaps and new liquidity, while
removing liquidity, merging and redeeming keep working. A market that is still open seven days after its
deadline can be voided by anyone, and every token then redeems for half of its collateral.

An outcome comes from one of two resolvers.

| Resolver | Where the outcome comes from |
| --- | --- |
| `PriceTouchResolver` | A Chainlink feed. YES needs one feed round between the start and the deadline that meets the threshold. NO opens one hour after the deadline, and no reporter is involved. |
| `AttestedResolver` | A reporter wallet that proposes the outcome with a link to its source. The reporter can cancel a wrong report for two hours, and after that anyone can finalize it. |

## Live on Base

All six contracts are verified on BaseScan.

| Contract | What it does | Address |
| --- | --- | --- |
| `ConditionalVault` | Holds the collateral and handles split, merge, resolve and redeem. Its owner can only create markets. | [`0x0b20acDFD9216436Aa7fC7Df9DDEAF0A5d16064c`](https://basescan.org/address/0x0b20acDFD9216436Aa7fC7Df9DDEAF0A5d16064c) |
| `UnlessGuardHook` | The Uniswap v4 hook on every pool. It keeps the pool registry, enforces the freeze and records each pool's price. | [`0xCAbdCF5DAB094851764f9Ccc76EadF20bf37e8c0`](https://basescan.org/address/0xCAbdCF5DAB094851764f9Ccc76EadF20bf37e8c0) |
| `UnlessRouter` | `buyStockIf`, `sellStockIf` and `seedDualLiquidity`. It holds no balance between calls. | [`0x2c9776089d78B87ccD475A7E564Fb1EC478f910D`](https://basescan.org/address/0x2c9776089d78B87ccD475A7E564Fb1EC478f910D) |

| Market | Question | Resolver | Trading ends |
| --- | --- | --- | --- |
| 1, MSTRc | BTC/USD touches $49,750 before the deadline | [`PriceTouchResolver`](https://basescan.org/address/0x5f138B051474Bff3487a875efA6be1ea09a35698) | 19 Dec 2026, 18:00 UTC |
| 2, NVDAc | NVIDIA's Q4 FY2027 revenue is at least $135 billion | [`AttestedResolver`](https://basescan.org/address/0x03B56D7b0Af391F4964F2AA1438b0508251302c9) | 16 Feb 2027 |
| 3, TSLAc | Unsupervised Robotaxi runs in a third US state | [`AttestedResolver`](https://basescan.org/address/0xc5D00bB19d9fC05e5866B6e16D111b57d567Bedb) | 31 Mar 2027 |

MSTRc, NVDAc and TSLAc are Coinbase's tokenized stocks on Base. They have 8 decimals and USDC has 6.

## Repository layout

| Path | Contents |
| --- | --- |
| `contracts/` | The Solidity contracts, their fork tests and the deploy scripts, built with Foundry on Uniswap v4 |
| `web/` | The website, the app and the keeper, built with Next.js 15, wagmi and viem |
| `deploy/` | systemd units, the Caddy site and the script that ships `web/` to a server |
| `docs/` | How to deploy the contracts and host the app, and the screenshots above |
| `sandbox.sh` | Starts a local fork of Base and deploys everything to it |

## Run it locally

You need [Foundry](https://getfoundry.sh) and Node 22.18 or newer. The contract libraries are git
submodules, so clone with them.

```bash
git clone --recurse-submodules https://github.com/moudybk1/unless.git
cd unless
```

1. Start the test chain and leave it running. It is a fork of Base mainnet, so Uniswap v4 is the real
   deployment, while the stock tokens, USDC and price feeds are mocks. Deploying takes a minute or two.

   ```bash
   ./sandbox.sh
   ```

2. In a second terminal, start the app and open http://localhost:3000.

   ```bash
   cd web && npm install && npm run dev
   ```

3. Click **Connect wallet**, pick **Test wallet: Trader** and sign the one-time statement. That wallet
   holds 100,000 test USDC and 1,000 of each test stock.

The **Sandbox** bar at the top of every app page holds the test tools. They mint more test tokens, push a
mock BTC/USD feed round and move the chain clock forward.

| To test | Do this |
| --- | --- |
| Buy or sell the stock in one outcome | Open a market and use the Trade tab |
| Split and merge | Split and merge tab |
| Add and remove liquidity | Liquidity tab |
| Resolve market 1 YES | Push a BTC round at 52500 or more, then Resolve YES on the Resolve tab |
| Resolve market 1 NO | Move the clock forward one day three times, then Resolve NO |
| Attested markets 2 and 3 | Connect **Test wallet: Deployer and reporter**, propose YES on the Resolve tab, move the clock two hours and finalize. NO can be proposed only after the deadline. |
| Freeze and void | Move the clock past the freeze, then seven days past the deadline, and void on the Resolve tab |
| Redeem | Portfolio |

To start again from a clean state, stop `sandbox.sh` with Ctrl+C and run it again.

The app also has `/guide`, a one-page guide for testers, and `/usage`, which counts wallets, trades,
volume and redemptions from contract events and keeps team wallets apart. `/api/impact` returns each
market's two prices and their gap as JSON.

## Tests

```bash
cd contracts && forge test
```

```bash
cd web && npm test && npm run typecheck
```

`forge test` runs 17 tests on a fork of Base against the real Uniswap v4 deployment. `npm test` covers
the price math, the feed scan the keeper uses, the log reader, the geofence, and a check that the app's
ABIs match the compiled contracts.

Coinbase's stock tokens cannot run on a Foundry or anvil fork. Their address holds a one-byte `0xef`
code that only Base's own nodes execute, so the fork tests use an 8-decimal mock instead. The path with
the real tokens is checked on Base itself without sending anything.

```bash
cd contracts && forge build && cd ../web && npm run rehearse:sim
```

That command uses `eth_simulateV1` on Base mainnet state to simulate a full deployment and an MSTRc
market with the real MSTRc and USDC. It seeds the pools, buys, sells, splits, merges, resolves and
redeems, and it must end with `REHEARSAL SIMULATION PASSED`.

## Keeper

The keeper resolves price-path markets from the Chainlink feed once a minute. It calls `resolveYes` with
a qualifying round, or `resolveNo` one hour after the deadline when no round qualified.

```bash
cd web && npm run keeper
```

Against Base, set `NEXT_PUBLIC_CHAIN=base`, `NEXT_PUBLIC_RPC_URL` and `KEEPER_PRIVATE_KEY`. Its wallet
needs only a little ETH for gas, because both calls are open to anyone.

## Deploying

- [Deploying to Base](docs/deploy.md) covers the core contracts, creating and seeding a market, and
  verifying on BaseScan.
- [Hosting the app](docs/hosting.md) covers a server with Caddy behind Cloudflare.

## Known limits

- The contracts are unaudited and not upgradeable.
- The reporter for markets 2 and 3 is the team's deployer wallet, a single key where a multisig would
  be safer.
- `resolveNo` opens one hour after the deadline without checking the feed's history, so a YES outcome
  relies on someone calling `resolveYes` before then. The keeper does that every minute and anyone else
  can too.
- Each pool was seeded with about $7 a side. The app caps a trade at 2% of the pool's reserve on the
  input side, which is about $0.14 per buy at that size.
- Coinbase's stock tokens can block transfers to or from an address, and a blocked address fails at
  split and redeem. Stock and USDC redeem in separate calls, so one failing does not hold up the other.
- The stock price feeds pause on weekends and market holidays. They are shown for reference only and
  never decide an outcome.
- The app turns away visitors from the US and asks for a signed statement on first connection. Direct
  contract calls cannot be blocked.

## License

MIT, see [LICENSE](LICENSE). `contracts/` started from uniswapfoundation/v4-template, and that template's
MIT notice is kept in [contracts/LICENSE](contracts/LICENSE).
