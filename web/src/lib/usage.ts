// Usage figures from contract events (document 03: "usage numbers read from the chain").
// Team wallets are counted apart, so the figures show non-team use only.
import type { Address, Hex } from "viem";

export type UsageEvent = {
  kind: "buy" | "sell" | "seed" | "split" | "merge" | "redeem";
  market: number;
  account: Address;
  tx: Hex;
  /** USDC side of a trade (raw, 6 decimals): paid in for a buy, received for a sell; 0 otherwise. */
  usdc: bigint;
};

export type MarketUsage = { id: number; buys: number; sells: number; volume: bigint; wallets: number };

export type Usage = {
  /** Non-team wallets that made at least one conditional buy or sell. */
  wallets: number;
  buys: number;
  sells: number;
  volume: bigint;
  redemptions: number;
  /** Distinct non-team transactions of any kind. */
  transactions: number;
  teamTransactions: number;
  markets: MarketUsage[];
};

export function summarize(events: UsageEvent[], team: readonly string[], marketIds: number[]): Usage {
  const isTeam = new Set(team.map((t) => t.toLowerCase()));
  const user = events.filter((e) => !isTeam.has(e.account.toLowerCase()));
  const trades = (ev: UsageEvent[]) => ev.filter((e) => e.kind === "buy" || e.kind === "sell");
  const wallets = (ev: UsageEvent[]) => new Set(trades(ev).map((e) => e.account.toLowerCase())).size;
  const count = (ev: UsageEvent[], kind: UsageEvent["kind"]) => ev.filter((e) => e.kind === kind).length;
  const volume = (ev: UsageEvent[]) => trades(ev).reduce((sum, e) => sum + e.usdc, 0n);
  return {
    wallets: wallets(user),
    buys: count(user, "buy"),
    sells: count(user, "sell"),
    volume: volume(user),
    redemptions: count(user, "redeem"),
    transactions: new Set(user.map((e) => e.tx)).size,
    teamTransactions: new Set(events.filter((e) => isTeam.has(e.account.toLowerCase())).map((e) => e.tx)).size,
    markets: marketIds.map((id) => {
      const m = user.filter((e) => e.market === id);
      return { id, buys: count(m, "buy"), sells: count(m, "sell"), volume: volume(m), wallets: wallets(m) };
    }),
  };
}
