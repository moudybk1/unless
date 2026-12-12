// Every number the app shows comes from one of these reads. No example prices.
import {
  encodeAbiParameters,
  keccak256,
  parseAbi,
  parseAbiItem,
  zeroAddress,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
import {
  attestedResolverAbi,
  erc20Abi,
  feedAbi,
  hookAbi,
  positionManagerAbi,
  priceResolverAbi,
  quoterAbi,
  stateViewAbi,
  vaultAbi,
} from "./abi";
import { deployment, type DeployedMarket } from "./chain";
import { logsSince } from "./logs";
import { summarize, type Usage, type UsageEvent } from "./usage";
import {
  feesOwed,
  fullRangeReserves,
  rawToUsd,
  sqrtPriceX96ToRaw,
  tickToRaw,
} from "./math";

export type PoolKey = {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
};

export const TICK_LOWER = -887250;
export const TICK_UPPER = 887250;
export const TWAP_WINDOW = 900; // 15 minutes, display only

export const poolId = (k: PoolKey): Hex =>
  keccak256(
    encodeAbiParameters(
      [
        { type: "address" },
        { type: "address" },
        { type: "uint24" },
        { type: "int24" },
        { type: "address" },
      ],
      [k.currency0, k.currency1, k.fee, k.tickSpacing, k.hooks],
    ),
  );

export type Pool = { key: PoolKey; id: Hex; stock: Address; usdc: Address; stockIs0: boolean };

export type MarketView = DeployedMarket & {
  usdc: Address;
  stockYes: Address;
  stockNo: Address;
  usdcYes: Address;
  usdcNo: Address;
  freezeTime: number;
  deadline: number;
  /** 0 OPEN, 1 YES, 2 NO, 3 VOID */
  state: number;
  yes: Pool;
  no: Pool;
};

const same = (x: Address, y: Address) => x.toLowerCase() === y.toLowerCase();

export async function fetchMarkets(client: PublicClient): Promise<MarketView[]> {
  const { vault, hook, markets } = deployment;
  const res = await client.multicall({
    allowFailure: false,
    contracts: markets.flatMap((m) => [
      { address: vault, abi: vaultAbi, functionName: "getMarket", args: [BigInt(m.id)] } as const,
      { address: hook, abi: hookAbi, functionName: "poolKey", args: [BigInt(m.id), true] } as const,
      { address: hook, abi: hookAbi, functionName: "poolKey", args: [BigInt(m.id), false] } as const,
    ]),
  });
  return markets.map((m, i) => {
    const mk = res[i * 3] as {
      stock: Address; usdc: Address; stockYes: Address; stockNo: Address;
      usdcYes: Address; usdcNo: Address; resolver: Address;
      freezeTime: bigint; deadline: bigint; state: number;
    };
    const pool = (key: PoolKey, stock: Address, usdc: Address): Pool => ({
      key, id: poolId(key), stock, usdc, stockIs0: same(key.currency0, stock),
    });
    return {
      ...m,
      resolver: mk.resolver,
      usdc: mk.usdc,
      stockYes: mk.stockYes,
      stockNo: mk.stockNo,
      usdcYes: mk.usdcYes,
      usdcNo: mk.usdcNo,
      freezeTime: Number(mk.freezeTime),
      deadline: Number(mk.deadline),
      state: Number(mk.state),
      yes: pool(res[i * 3 + 1] as PoolKey, mk.stockYes, mk.usdcYes),
      no: pool(res[i * 3 + 2] as PoolKey, mk.stockNo, mk.usdcNo),
    };
  });
}

export type PoolState = {
  sqrtPriceX96: bigint;
  /** The pool's tick: a 0.01% price step. seedDualLiquidity is held to it. */
  tick: number;
  liquidity: bigint;
  /** USD per share, current pool price. */
  price: number;
  /** USD per share, 15-minute average from the hook. Falls back to the current price. */
  avg: number;
  /** Raw reserves of the conditional stock token and the conditional USDC token. */
  stockReserve: bigint;
  usdcReserve: bigint;
};

export type Impact = {
  yes: PoolState;
  no: PoolState;
  impactUsd: number;
  /** Impact in USD divided by the Chainlink reference price. Null when the feed cannot be read. */
  impactPct: number | null;
  ref: number | null;
  refUpdatedAt: number | null;
  block: bigint;
  blockTime: number;
};

export async function fetchImpact(client: PublicClient, m: MarketView): Promise<Impact> {
  const sv = { address: deployment.stateView, abi: stateViewAbi } as const;
  const hk = { address: deployment.hook, abi: hookAbi } as const;
  const feed = { address: m.stockFeed, abi: feedAbi } as const;
  const [block, r] = await Promise.all([
    client.getBlock(),
    client.multicall({
      contracts: [
        { ...sv, functionName: "getSlot0", args: [m.yes.id] },
        { ...sv, functionName: "getSlot0", args: [m.no.id] },
        { ...sv, functionName: "getLiquidity", args: [m.yes.id] },
        { ...sv, functionName: "getLiquidity", args: [m.no.id] },
        { ...hk, functionName: "twapTick", args: [m.yes.id, TWAP_WINDOW] },
        { ...hk, functionName: "twapTick", args: [m.no.id, TWAP_WINDOW] },
        { ...feed, functionName: "latestRoundData" },
        { ...feed, functionName: "decimals" },
      ],
    }),
  ]);
  const slot = (i: number) => {
    const v = r[i];
    if (v.status !== "success") throw new Error("Pool price could not be read from StateView.");
    return v.result as readonly [bigint, number, number, number];
  };
  const pool = (p: Pool, slotIdx: number, liqIdx: number, twapIdx: number): PoolState => {
    const [sqrtPriceX96, tick] = slot(slotIdx);
    const liquidity = r[liqIdx].status === "success" ? (r[liqIdx].result as bigint) : 0n;
    const price = rawToUsd(sqrtPriceX96ToRaw(sqrtPriceX96), p.stockIs0);
    const twap = r[twapIdx];
    // A tick is a 0.01% price step rounded down. If the average tick is the current tick the price
    // has not moved, so show the exact price; otherwise read the middle of the step, so the YES
    // and NO pools (whose token order can differ) are not rounded in opposite directions.
    const avg =
      twap.status !== "success" || Number(twap.result) === tick
        ? price
        : rawToUsd(tickToRaw(Number(twap.result) + 0.5), p.stockIs0);
    const { reserve0, reserve1 } = fullRangeReserves(liquidity, sqrtPriceX96);
    return {
      sqrtPriceX96,
      tick,
      liquidity,
      price,
      avg,
      stockReserve: p.stockIs0 ? reserve0 : reserve1,
      usdcReserve: p.stockIs0 ? reserve1 : reserve0,
    };
  };
  const yes = pool(m.yes, 0, 2, 4);
  const no = pool(m.no, 1, 3, 5);
  let ref: number | null = null;
  let refUpdatedAt: number | null = null;
  if (r[6].status === "success" && r[7].status === "success") {
    const round = r[6].result as readonly [bigint, bigint, bigint, bigint, bigint];
    ref = Number(round[1]) / 10 ** Number(r[7].result);
    refUpdatedAt = Number(round[3]);
  }
  const impactUsd = yes.avg - no.avg;
  return {
    yes,
    no,
    impactUsd,
    impactPct: ref ? impactUsd / ref : null,
    ref,
    refUpdatedAt,
    block: block.number,
    blockTime: Number(block.timestamp),
  };
}

export type Balances = {
  eth: bigint;
  stock: bigint;
  usdc: bigint;
  stockYes: bigint;
  stockNo: bigint;
  usdcYes: bigint;
  usdcNo: bigint;
  allowance: { usdcRouter: bigint; stockRouter: bigint; usdcVault: bigint; stockVault: bigint };
};

export async function fetchBalances(
  client: PublicClient,
  m: MarketView,
  account: Address,
): Promise<Balances> {
  const bal = (token: Address) =>
    ({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account] }) as const;
  const alw = (token: Address, spender: Address) =>
    ({ address: token, abi: erc20Abi, functionName: "allowance", args: [account, spender] }) as const;
  const [eth, r] = await Promise.all([
    client.getBalance({ address: account }),
    client.multicall({
      allowFailure: false,
      contracts: [
        bal(m.stock), bal(m.usdc), bal(m.stockYes), bal(m.stockNo), bal(m.usdcYes), bal(m.usdcNo),
        alw(m.usdc, deployment.router), alw(m.stock, deployment.router),
        alw(m.usdc, deployment.vault), alw(m.stock, deployment.vault),
      ],
    }),
  ]);
  const v = r as bigint[];
  return {
    eth, stock: v[0], usdc: v[1], stockYes: v[2], stockNo: v[3], usdcYes: v[4], usdcNo: v[5],
    allowance: { usdcRouter: v[6], stockRouter: v[7], usdcVault: v[8], stockVault: v[9] },
  };
}

/** Swap preview from the v4 Quoter. The quoter is called, not sent; it reverts internally to return the quote. */
export async function quoteExactIn(
  client: PublicClient,
  pool: Pool,
  tokenIn: Address,
  amountIn: bigint,
): Promise<bigint> {
  const { result } = await client.simulateContract({
    address: deployment.quoter,
    abi: quoterAbi,
    functionName: "quoteExactInputSingle",
    args: [
      {
        poolKey: pool.key,
        zeroForOne: same(pool.key.currency0, tokenIn),
        exactAmount: amountIn,
        hookData: "0x",
      },
    ],
  });
  return result[0];
}

export type FeedRound = { roundId: bigint; answer: bigint; updatedAt: number };

export type ResolverInfo =
  | {
      kind: "price";
      feed: Address;
      threshold: bigint;
      above: boolean;
      startTime: number;
      deadline: number;
      latest: FeedRound;
      feedDecimals: number;
    }
  | {
      kind: "attested";
      reporter: Address;
      deadline: number;
      proposal: { active: boolean; yes: boolean; proposedAt: number; sourceUrl: string };
    };

export async function fetchResolver(client: PublicClient, m: MarketView): Promise<ResolverInfo> {
  if (m.resolverKind === "price") {
    const c = { address: m.resolver, abi: priceResolverAbi } as const;
    const [feed, threshold, above, startTime, deadline] = await client.multicall({
      allowFailure: false,
      contracts: [
        { ...c, functionName: "feed" },
        { ...c, functionName: "threshold" },
        { ...c, functionName: "above" },
        { ...c, functionName: "startTime" },
        { ...c, functionName: "deadline" },
      ],
    });
    const [latest, feedDecimals] = await client.multicall({
      allowFailure: false,
      contracts: [
        { address: feed, abi: feedAbi, functionName: "latestRoundData" },
        { address: feed, abi: feedAbi, functionName: "decimals" },
      ],
    });
    return {
      kind: "price",
      feed,
      threshold,
      above,
      startTime: Number(startTime),
      deadline: Number(deadline),
      latest: { roundId: latest[0], answer: latest[1], updatedAt: Number(latest[3]) },
      feedDecimals,
    };
  }
  const c = { address: m.resolver, abi: attestedResolverAbi } as const;
  const [reporter, deadline, proposal] = await client.multicall({
    allowFailure: false,
    contracts: [
      { ...c, functionName: "reporter" },
      { ...c, functionName: "deadline" },
      { ...c, functionName: "proposal" },
    ],
  });
  return {
    kind: "attested",
    reporter,
    deadline: Number(deadline),
    proposal: {
      active: proposal[0],
      yes: proposal[1],
      proposedAt: Number(proposal[2]),
      sourceUrl: proposal[3],
    },
  };
}

/** Per market window: the newest feed round findQualifyingRound has read without finding one that qualifies. */
const checkedTo = new Map<string, bigint>();

/**
 * Looks back through the feed rounds for one that resolves the market YES: updated between market
 * open and the deadline, with a price that meets the threshold. Reads newest first, back to the
 * market's start the first time and to the last round it read after that, and throws when a round
 * cannot be read, so "none" is never a guess.
 * Stops at the start of the feed's current Chainlink phase; rounds of an older phase are not read.
 */
export async function findQualifyingRound(
  client: PublicClient,
  info: Extract<ResolverInfo, { kind: "price" }>,
  chunk = 200,
): Promise<FeedRound | null> {
  const key = [info.feed, info.startTime, info.deadline, info.threshold, info.above].join(":");
  const first = ((info.latest.roundId >> 64n) << 64n) + 1n; // round ids restart in each phase
  const seen = checkedTo.get(key) ?? 0n;
  const stop = seen >= first ? seen : first - 1n;
  scan: for (let hi = info.latest.roundId; hi > stop; hi -= BigInt(chunk)) {
    const ids = Array.from({ length: chunk }, (_, i) => hi - BigInt(i)).filter((id) => id > stop);
    const rounds = await client.multicall({
      allowFailure: false,
      batchSize: 8192,
      contracts: ids.map(
        (id) =>
          ({ address: info.feed, abi: feedAbi, functionName: "getRoundData", args: [id] }) as const,
      ),
    });
    for (const [roundId, answer, , updatedAt] of rounds) {
      const t = Number(updatedAt);
      if (t < info.startTime) break scan; // older rounds are out of the window too
      const meets = info.above ? answer >= info.threshold : answer <= info.threshold;
      if (answer > 0n && meets && t <= info.deadline) return { roundId, answer, updatedAt: t };
    }
  }
  checkedTo.set(key, info.latest.roundId);
  return null;
}

export type PricePoint = { t: number; isYes: boolean; price: number };

const causalEvent = parseAbiItem(
  "event CausalPriceUpdated(uint256 indexed marketId, bool indexed isYesPool, uint160 sqrtPriceX96, int24 tick, uint256 timestamp)",
);

/** Price history straight from the hook's events (document 02: charts can read getLogs directly). */
export async function fetchHistory(client: PublicClient, m: MarketView): Promise<PricePoint[]> {
  const { hook, deployBlock } = deployment;
  const logs = await logsSince(`history:${hook}:${m.id}`, deployBlock, await client.getBlockNumber(), (fromBlock, toBlock) =>
    client.getLogs({ address: hook, event: causalEvent, args: { marketId: BigInt(m.id) }, fromBlock, toBlock }),
  );
  return logs.map((l) => {
    const isYes = Boolean(l.args.isYesPool);
    const pool = isYes ? m.yes : m.no;
    return {
      t: Number(l.args.timestamp),
      isYes,
      price: rawToUsd(sqrtPriceX96ToRaw(l.args.sqrtPriceX96 ?? 0n), pool.stockIs0),
    };
  });
}

export type Position = {
  tokenId: bigint;
  isYes: boolean;
  liquidity: bigint;
  /** Conditional token amounts the position holds now. */
  stockAmount: bigint;
  usdcAmount: bigint;
  /** Fees earned and not yet collected. */
  stockFees: bigint;
  usdcFees: bigint;
};

const seededEvent = parseAbiItem(
  "event LiquiditySeeded(uint256 indexed id, address indexed provider, uint256 yesTokenId, uint256 noTokenId)",
);

export async function fetchPositions(
  client: PublicClient,
  m: MarketView,
  account: Address,
  impact: Impact,
): Promise<Position[]> {
  const { router, deployBlock } = deployment;
  const logs = await logsSince(`seeded:${router}:${m.id}:${account.toLowerCase()}`, deployBlock, impact.block, (fromBlock, toBlock) =>
    client.getLogs({ address: router, event: seededEvent, args: { id: BigInt(m.id), provider: account }, fromBlock, toBlock }),
  );
  const ids = logs.flatMap((l) => [
    { tokenId: l.args.yesTokenId ?? 0n, isYes: true },
    { tokenId: l.args.noTokenId ?? 0n, isYes: false },
  ]);
  if (ids.length === 0) return [];
  const pm = deployment.positionManager;
  const sv = { address: deployment.stateView, abi: stateViewAbi } as const;
  const salt = (id: bigint) => `0x${id.toString(16).padStart(64, "0")}` as Hex;
  const r = await client.multicall({
    contracts: ids.flatMap(({ tokenId, isYes }) => {
      const pid = (isYes ? m.yes : m.no).id;
      return [
        { address: pm, abi: positionManagerAbi, functionName: "ownerOf", args: [tokenId] } as const,
        { ...sv, functionName: "getPositionInfo", args: [pid, pm, TICK_LOWER, TICK_UPPER, salt(tokenId)] } as const,
        { ...sv, functionName: "getFeeGrowthInside", args: [pid, TICK_LOWER, TICK_UPPER] } as const,
      ];
    }),
  });
  const out: Position[] = [];
  ids.forEach(({ tokenId, isYes }, i) => {
    const [owner, info, growth] = [r[i * 3], r[i * 3 + 1], r[i * 3 + 2]];
    // A burned or transferred position is no longer this account's.
    if (owner.status !== "success" || !same(owner.result as Address, account)) return;
    if (info.status !== "success" || growth.status !== "success") return;
    const [liquidity, last0, last1] = info.result as readonly [bigint, bigint, bigint];
    const [now0, now1] = growth.result as readonly [bigint, bigint];
    const pool = isYes ? m.yes : m.no;
    const state = isYes ? impact.yes : impact.no;
    const { reserve0, reserve1 } = fullRangeReserves(liquidity, state.sqrtPriceX96);
    const fee0 = feesOwed(now0, last0, liquidity);
    const fee1 = feesOwed(now1, last1, liquidity);
    out.push({
      tokenId,
      isYes,
      liquidity,
      stockAmount: pool.stockIs0 ? reserve0 : reserve1,
      usdcAmount: pool.stockIs0 ? reserve1 : reserve0,
      stockFees: pool.stockIs0 ? fee0 : fee1,
      usdcFees: pool.stockIs0 ? fee1 : fee0,
    });
  });
  return out;
}

/** Token data panel: the stock token's on-chain multiplier. Null when the token does not expose it. */
export async function fetchUiMultiplier(client: PublicClient, stock: Address): Promise<number | null> {
  if (stock === zeroAddress) return null;
  try {
    const v = await client.readContract({ address: stock, abi: erc20Abi, functionName: "uiMultiplier" });
    return Number(v) / 1e18;
  } catch {
    return null;
  }
}

const routerEvents = parseAbi([
  "event ConditionalBuy(uint256 indexed id, address indexed account, bool onYes, uint256 usdcIn, uint256 stockOut)",
  "event ConditionalSell(uint256 indexed id, address indexed account, bool onYes, uint256 stockIn, uint256 usdcOut)",
  "event LiquiditySeeded(uint256 indexed id, address indexed provider, uint256 yesTokenId, uint256 noTokenId)",
]);
const vaultEvents = parseAbi([
  "event Split(uint256 indexed id, address indexed account, bool isStock, uint256 amount)",
  "event Merged(uint256 indexed id, address indexed account, bool isStock, uint256 amount)",
  "event Redeemed(uint256 indexed id, address indexed account, bool isStock, uint256 amount)",
  "event RedeemedVoid(uint256 indexed id, address indexed account, bool isStock, bool isYesToken, uint256 amount)",
]);
const KIND = {
  ConditionalBuy: "buy",
  ConditionalSell: "sell",
  LiquiditySeeded: "seed",
  Split: "split",
  Merged: "merge",
  Redeemed: "redeem",
  RedeemedVoid: "redeem",
} as const;

/** Usage since deployment, from the router's and the vault's events. */
export async function fetchUsage(client: PublicClient): Promise<Usage & { block: bigint }> {
  const { router, vault, deployBlock, team, markets } = deployment;
  const latest = await client.getBlockNumber();
  const [r, v] = await Promise.all([
    logsSince(`usage:${router}`, deployBlock, latest, (fromBlock, toBlock) =>
      client.getLogs({ address: router, events: routerEvents, fromBlock, toBlock }),
    ),
    logsSince(`usage:${vault}`, deployBlock, latest, (fromBlock, toBlock) =>
      client.getLogs({ address: vault, events: vaultEvents, fromBlock, toBlock }),
    ),
  ]);
  const events: UsageEvent[] = [...r, ...v].flatMap((l) => {
    const args = l.args as { id?: bigint; account?: Address; provider?: Address; usdcIn?: bigint; usdcOut?: bigint };
    const account = args.account ?? args.provider;
    // The vault's Split inside a router trade names the router; the router's own event names the user.
    if (!account || same(account, router) || !l.transactionHash) return [];
    return [
      {
        kind: KIND[l.eventName],
        market: Number(args.id),
        account,
        tx: l.transactionHash,
        usdc: args.usdcIn ?? args.usdcOut ?? 0n,
      },
    ];
  });
  return { ...summarize(events, team, markets.map((m) => m.id)), block: latest };
}
