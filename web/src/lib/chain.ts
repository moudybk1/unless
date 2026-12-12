import { defineChain, getAddress, zeroAddress, type Address } from "viem";
import { base, baseSepolia } from "viem/chains";
import baseJson from "./deployments/base.json";
import localJson from "./deployments/local.json";
import sepoliaJson from "./deployments/sepolia.json";

/**
 * "local" = anvil fork of Base with mock tokens. "sepolia" = Base Sepolia with the same mocks, open to
 * anyone. "base" = Base mainnet. Default: local in development, base in a production build.
 */
const wanted = process.env.NEXT_PUBLIC_CHAIN ?? (process.env.NODE_ENV === "development" ? "local" : "base");
export const NETWORK: "local" | "sepolia" | "base" =
  wanted === "local" || wanted === "sepolia" ? wanted : "base";
/** Mock tokens and feeds with open faucets: the local fork or Base Sepolia. */
export const IS_SANDBOX = NETWORK !== "base";
/** The local anvil chain only: test wallets and a clock that can be moved forward. */
export const IS_LOCAL = NETWORK === "local";

export const localFork = defineChain({
  id: 31337,
  name: "Base fork (local sandbox)",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: {
      http: [process.env.NEXT_PUBLIC_LOCAL_RPC_URL ?? "http://127.0.0.1:8545"],
    },
  },
  contracts: {
    multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" },
  },
});

export const chain = { local: localFork, sepolia: baseSepolia, base }[NETWORK];
export const rpcUrl = IS_LOCAL
  ? localFork.rpcUrls.default.http[0]
  : (process.env.NEXT_PUBLIC_RPC_URL ?? chain.rpcUrls.default.http[0]);

export type ResolverKind = "price" | "attested";
export type DeployedMarket = {
  id: number;
  symbol: string;
  stock: Address;
  stockFeed: Address;
  resolver: Address;
  resolverKind: ResolverKind;
};
export type Deployment = {
  chainId: number;
  deployBlock: bigint;
  vault: Address;
  hook: Address;
  router: Address;
  poolManager: Address;
  positionManager: Address;
  quoter: Address;
  stateView: Address;
  permit2: Address;
  usdc: Address;
  btcFeed: Address;
  markets: DeployedMarket[];
  /** Team wallets: their transactions are labelled and kept out of the usage figures. */
  team: Address[];
};

const raw = { local: localJson, sepolia: sepoliaJson, base: baseJson }[NETWORK];
const a = (v: string) => getAddress(v.toLowerCase());

export const deployment: Deployment = {
  chainId: raw.chainId,
  deployBlock: BigInt(raw.deployBlock),
  vault: a(raw.vault),
  hook: a(raw.hook),
  router: a(raw.router),
  poolManager: a(raw.poolManager),
  positionManager: a(raw.positionManager),
  quoter: a(raw.quoter),
  stateView: a(raw.stateView),
  permit2: a(raw.permit2),
  usdc: a(raw.usdc),
  btcFeed: a(raw.btcFeed),
  markets: raw.markets.map((m) => ({
    id: m.id,
    symbol: m.symbol,
    stock: a(m.stock),
    stockFeed: a(m.stockFeed),
    resolver: a(m.resolver),
    resolverKind: m.resolverKind as ResolverKind,
  })),
  team: (raw.team as string[]).map(a),
};

/** False until the Unless contracts exist on the selected network. */
export const IS_DEPLOYED = deployment.vault !== zeroAddress;

export function explorerUrl(kind: "address" | "tx", value: string): string | null {
  if (IS_LOCAL) return null;
  return `https://${NETWORK === "sepolia" ? "sepolia." : ""}basescan.org/${kind}/${value}`;
}

/** Anvil's public development accounts. Sandbox only; never used on mainnet. */
export const SANDBOX_ACCOUNTS = [
  { label: "Deployer and reporter", address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" },
  { label: "Trader", address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" },
] as const;
