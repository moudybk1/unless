// Read-only rehearsal on Base mainnet state with eth_simulateV1: deploys Unless, opens an MSTRc market
// with the real MSTRc and USDC, seeds both pools, buys, sells, resolves and redeems. Nothing is sent.
// Needs `forge build` in contracts/ first. Run: npm run rehearse:sim (optional args: <contracts dir> <rpc url>).
import { readFileSync } from "node:fs";
import {
  createPublicClient, http, encodeAbiParameters, encodeFunctionData, encodeDeployData, getContractAddress,
  keccak256, concat, pad, toHex, parseAbi, decodeFunctionResult, getAddress,
} from "viem";
import { base } from "viem/chains";

const dir = process.argv[2] ?? new URL("../../contracts", import.meta.url).pathname;
const rpc = process.argv[3] ?? process.env.NEXT_PUBLIC_RPC_URL ?? "https://mainnet.base.org";
const art = (n) => JSON.parse(readFileSync(`${dir}/out/${n}.sol/${n}.json`, "utf8"));
const client = createPublicClient({ chain: base, transport: http(rpc) });

const MSTRC = "0xb2000000000000000000004884b426556b92883d";
const MSTRC_FEED = "0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const PM = "0x498581fF718922c3f8e6A244956aF099B2652b2b";
const POSM = "0x7C5f5A4bBd8fD63184577525326123B519429bDc";
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const FACTORY = "0x4e59b44847b379578588920cA78FbF26c0B4956C";
// Any address that holds at least 5.2 MSTRc and 350 USDC on Base; the simulation only borrows its balances.
const USER = getAddress(process.env.SIM_HOLDER ?? "0xe4a42541e0f1623539652d33c612e9aee950c827");
const D = getAddress("0x00000000000000000000000000000000000Dec10"); // fresh deployer, nonce 0

const vaultArt = art("ConditionalVault"), hookArt = art("UnlessGuardHook"), routerArt = art("UnlessRouter");
const erc20 = parseAbi([
  "function approve(address,uint256) returns (bool)",
  "function balanceOf(address) view returns (uint256)",
]);
const feedAbi = parseAbi(["function latestRoundData() view returns (uint80,int256,uint256,uint256,uint80)"]);
const pmAbi = parseAbi([
  "struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }",
  "function initialize(PoolKey key, uint160 sqrtPriceX96) returns (int24)",
]);

// Addresses: the vault and router by the deployer's nonce, the hook by CREATE2 with mined flags.
const vault = getContractAddress({ from: D, nonce: 0n });
const hookInit = encodeDeployData({ abi: hookArt.abi, bytecode: hookArt.bytecode.object, args: [PM, vault, D] });
const FLAGS = (1n << 13n) | (1n << 11n) | (1n << 7n) | (1n << 6n); // beforeInitialize, beforeAddLiquidity, beforeSwap, afterSwap
const initHash = keccak256(hookInit);
let salt, hook;
for (let i = 0n; ; i++) {
  salt = pad(toHex(i), { size: 32 });
  hook = getContractAddress({ opcode: "CREATE2", from: FACTORY, salt, bytecodeHash: initHash });
  if ((BigInt(hook) & 0x3fffn) === FLAGS) break;
}
const router = getContractAddress({ from: D, nonce: 2n });
const tok = (n) => getContractAddress({ from: vault, nonce: BigInt(n) }); // created by the vault, nonce 1..4
const [stockYes, stockNo, usdcYes, usdcNo] = [1, 2, 3, 4].map(tok);

const latest = await client.getBlock();
const [, price8] = await client.readContract({ address: MSTRC_FEED, abi: feedAbi, functionName: "latestRoundData" });
const deadline = latest.timestamp + 86400n;
const key = (s, u) => {
  const [c0, c1] = BigInt(s) < BigInt(u) ? [s, u] : [u, s];
  return { currency0: c0, currency1: c1, fee: 1500, tickSpacing: 30, hooks: hook };
};
const isqrt = (n) => { let x = n, y = (x + 1n) / 2n; while (y < x) { x = y; y = (x + n / x) / 2n; } return x; };
const sqrtP = (stockIs0) => isqrt(((stockIs0 ? price8 : 10n ** 10n) << 192n) / (stockIs0 ? 10n ** 10n : price8));

// The tick the pool opens at, for seedDualLiquidity's price bound (within 100 ticks, so float precision is ample).
const tickOf = (stockIs0) => Math.floor(Math.log((Number(sqrtP(stockIs0)) / 2 ** 96) ** 2) / Math.log(1.0001));
const seedStock = 5n * 10n ** 8n; // 5 MSTRc
const seedUsdc = (seedStock * price8) / 10n ** 10n;
const fn = (abi, functionName, args) => encodeFunctionData({ abi, functionName, args });
const V = (f, a) => fn(vaultArt.abi, f, a), H = (f, a) => fn(hookArt.abi, f, a), R = (f, a) => fn(routerArt.abi, f, a);
const bal = (token, who) => ({ label: `balance ${who === USER ? "user" : who}`, from: D, to: token, data: fn(erc20, "balanceOf", [who]), read: true });

const steps = [
  { label: "deploy vault", from: D, data: encodeDeployData({ abi: vaultArt.abi, bytecode: vaultArt.bytecode.object, args: [D] }) },
  { label: "deploy hook (CREATE2)", from: D, to: FACTORY, data: concat([salt, hookInit]) },
  { label: "deploy router", from: D, data: encodeDeployData({ abi: routerArt.abi, bytecode: routerArt.bytecode.object, args: [vault, hook, PM, POSM, PERMIT2] }) },
  { label: "createMarket(real MSTRc, real USDC)", from: D, to: vault, data: V("createMarket", [MSTRC, USDC, D, deadline, deadline]) },
  { label: "registerPool YES", from: D, to: hook, data: H("registerPool", [key(stockYes, usdcYes), 1n, true]) },
  { label: "registerPool NO", from: D, to: hook, data: H("registerPool", [key(stockNo, usdcNo), 1n, false]) },
  { label: "initialize YES pool", from: D, to: PM, data: fn(pmAbi, "initialize", [key(stockYes, usdcYes), sqrtP(BigInt(stockYes) < BigInt(usdcYes))]) },
  { label: "initialize NO pool", from: D, to: PM, data: fn(pmAbi, "initialize", [key(stockNo, usdcNo), sqrtP(BigInt(stockNo) < BigInt(usdcNo))]) },
  { label: "approve router MSTRc", from: USER, to: MSTRC, data: fn(erc20, "approve", [router, 10n ** 12n]) },
  { label: "approve router USDC", from: USER, to: USDC, data: fn(erc20, "approve", [router, 10n ** 12n]) },
  { label: "seedDualLiquidity (real MSTRc in vault)", from: USER, to: router, data: R("seedDualLiquidity", [1n, seedStock, seedUsdc, tickOf(BigInt(stockYes) < BigInt(usdcYes)), tickOf(BigInt(stockNo) < BigInt(usdcNo)), 100]) },
  { label: "buyStockIf YES, 10 USDC", from: USER, to: router, data: R("buyStockIf", [1n, true, 10n * 10n ** 6n, 1n, deadline]) },
  { label: "sellStockIf NO, 0.1 MSTRc", from: USER, to: router, data: R("sellStockIf", [1n, false, 10n ** 7n, 1n, deadline]) },
  { label: "approve vault MSTRc", from: USER, to: MSTRC, data: fn(erc20, "approve", [vault, 10n ** 8n]) },
  { label: "split 0.01 MSTRc", from: USER, to: vault, data: V("split", [1n, true, 10n ** 6n]) },
  { label: "merge 0.01 MSTRc (vault sends real MSTRc)", from: USER, to: vault, data: V("merge", [1n, true, 10n ** 6n]) },
  { label: "approve vault USDC", from: USER, to: USDC, data: fn(erc20, "approve", [vault, 10n ** 6n]) },
  { label: "split 1 USDC", from: USER, to: vault, data: V("split", [1n, false, 10n ** 6n]) },
  bal(MSTRC, USER),
  { label: "resolve YES (deployer is the resolver here)", from: D, to: vault, data: V("resolve", [1n, 1]) },
  { label: "redeem 0.1 MSTRc-YES for real MSTRc", from: USER, to: vault, data: V("redeem", [1n, true, 10n ** 7n]) },
  bal(MSTRC, USER),
  { label: "redeem 1 USDC-YES for real USDC", from: USER, to: vault, data: V("redeem", [1n, false, 10n ** 6n]) },
  bal(MSTRC, vault),
  bal(USDC, vault),
];

const [block] = await client.simulateBlocks({
  blocks: [{ calls: steps.map(({ from, to, data }) => ({ account: from, to, data })) }],
});
let ok = true;
block.calls.forEach((c, i) => {
  const s = steps[i];
  const good = c.status === "success";
  ok &&= good;
  const extra = s.read && good ? ` = ${BigInt(c.data).toString()}` : !good ? ` -> ${c.error?.shortMessage ?? c.error?.message ?? "reverted"}` : "";
  console.log(`${good ? "ok  " : "FAIL"} ${s.label}${extra}`);
});
console.log(`vault ${vault}\nhook ${hook}\nrouter ${router}\nMSTRc price ${Number(price8) / 1e8}`);
console.log(ok ? "REHEARSAL SIMULATION PASSED" : "REHEARSAL SIMULATION FAILED");
process.exitCode = ok ? 0 : 1;
