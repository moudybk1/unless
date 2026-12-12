// Keeper for the price-path markets (Market 1). Once a minute it reads the Chainlink feed and:
//   - calls resolveYes(roundId) when a feed round inside the market window meets the threshold
//     (every round since the market opened is read, also after a restart);
//   - calls resolveNo() from one hour after the deadline if YES has not been resolved.
// Anyone can run it; the contracts check everything again.
//
//   sandbox:  node scripts/keeper.mjs
//   Sepolia:  NEXT_PUBLIC_CHAIN=sepolia KEEPER_PRIVATE_KEY=0x... node scripts/keeper.mjs
//   Base:     NEXT_PUBLIC_CHAIN=base KEEPER_PRIVATE_KEY=0x... node scripts/keeper.mjs
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { scan } from "./scan.mjs";

const network = process.env.NEXT_PUBLIC_CHAIN ?? "local";
const d = JSON.parse(readFileSync(new URL(`../src/lib/deployments/${network}.json`, import.meta.url), "utf8"));
const rpc =
  network === "local"
    ? (process.env.NEXT_PUBLIC_LOCAL_RPC_URL ?? "http://127.0.0.1:8545")
    : (process.env.NEXT_PUBLIC_RPC_URL ?? (network === "sepolia" ? "https://sepolia.base.org" : "https://mainnet.base.org"));
// Sandbox default: anvil's public test account 2. It holds nothing outside a local chain.
const key =
  process.env.KEEPER_PRIVATE_KEY ??
  (network === "local" ? "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" : null);
if (!key) throw new Error("Set KEEPER_PRIVATE_KEY to a funded Base account.");

const chain = {
  id: d.chainId,
  name: network,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [rpc] } },
};
const account = privateKeyToAccount(key);
const pub = createPublicClient({ chain, transport: http(rpc) });
const wallet = createWalletClient({ account, chain, transport: http(rpc) });

const abi = parseAbi([
  "struct Market { address stock; address usdc; address stockYes; address stockNo; address usdcYes; address usdcNo; address resolver; uint64 freezeTime; uint64 deadline; uint8 state; }",
  "function getMarket(uint256 id) view returns (Market)",
  "function feed() view returns (address)",
  "function threshold() view returns (int256)",
  "function above() view returns (bool)",
  "function startTime() view returns (uint64)",
  "function deadline() view returns (uint64)",
  "function resolveYes(uint80 roundId)",
  "function resolveNo()",
  "function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
  "function getRoundData(uint80 roundId) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)",
]);

const log = (...a) => console.log(new Date().toISOString(), ...a);
const scans = new Map(); // market id -> scan state, see scan.mjs
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11"; // the same on Base, Base Sepolia and the fork

async function send(resolver, functionName, args) {
  const hash = await wallet.writeContract({ address: resolver, abi, functionName, args });
  const receipt = await pub.waitForTransactionReceipt({ hash });
  log(functionName, receipt.status, hash);
}

async function check(m) {
  const market = await pub.readContract({ address: d.vault, abi, functionName: "getMarket", args: [BigInt(m.id)] });
  if (market.state !== 0) return; // already resolved or void
  const get = (functionName) => pub.readContract({ address: m.resolver, abi, functionName });
  const [feed, threshold, above, startTime, deadline] = await Promise.all(
    ["feed", "threshold", "above", "startTime", "deadline"].map(get),
  );
  // The block is read before the feed: every round up to the deadline is in `latest` once it says the hour has passed.
  const { timestamp } = await pub.getBlock();
  const [latest] = await pub.readContract({ address: feed, abi, functionName: "latestRoundData" });
  const read = async (ids) =>
    (
      await pub.multicall({
        allowFailure: false,
        multicallAddress: MULTICALL3,
        batchSize: 8192,
        contracts: ids.map((id) => ({ address: feed, abi, functionName: "getRoundData", args: [id] })),
      })
    ).map(([, answer, , updatedAt]) => [answer, updatedAt]);

  if (!scans.has(m.id)) scans.set(m.id, {});
  const s = scans.get(m.id);
  const round = await scan(s, { latest, startTime, deadline, threshold, above }, read);
  if (round !== null) {
    log(`market ${m.id}: round ${round} meets the threshold`);
    return send(m.resolver, "resolveYes", [round]);
  }
  if (timestamp < deadline + 3600n) return;
  if (s.cut)
    return log(
      `market ${m.id}: the feed changed phase after the market opened, so its older rounds were not checked.`,
      "Not calling resolveNo. Check those rounds by hand.",
    );
  log(`market ${m.id}: one hour past the deadline with no qualifying round`);
  return send(m.resolver, "resolveNo", []);
}

async function tick() {
  for (const m of d.markets.filter((x) => x.resolverKind === "price"))
    await check(m).catch((e) => log(`market ${m.id}:`, e.shortMessage ?? e.message));
}

log(`keeper ${account.address} on ${network} (${rpc})`);
// One pass at a time: the first scan of a long market window can take longer than a minute.
for (;;) {
  await tick();
  await new Promise((r) => setTimeout(r, 60_000));
}
