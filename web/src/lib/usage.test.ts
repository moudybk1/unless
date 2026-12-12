import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize, type UsageEvent } from "./usage.ts";

const A = "0x00000000000000000000000000000000000000aa";
const B = "0x00000000000000000000000000000000000000bb";
const TEAM = "0x00000000000000000000000000000000000000Cc";
const ev = (kind: UsageEvent["kind"], account: string, tx: string, usdc = 0n, market = 1): UsageEvent =>
  ({ kind, market, account, tx, usdc }) as UsageEvent;

test("team wallets are counted apart and wallets are counted once", () => {
  const u = summarize(
    [
      ev("buy", A, "0x1", 10_000_000n),
      ev("buy", A, "0x2", 5_000_000n),
      ev("sell", B, "0x3", 2_000_000n, 2),
      ev("redeem", A, "0x4"),
      ev("buy", TEAM.toLowerCase(), "0x5", 99_000_000n),
      ev("seed", TEAM, "0x6"),
    ],
    [TEAM],
    [1, 2, 3],
  );
  assert.equal(u.wallets, 2);
  assert.equal(u.buys, 2);
  assert.equal(u.sells, 1);
  assert.equal(u.volume, 17_000_000n);
  assert.equal(u.redemptions, 1);
  assert.equal(u.transactions, 4);
  assert.equal(u.teamTransactions, 2);
  assert.deepEqual(u.markets[0], { id: 1, buys: 2, sells: 0, volume: 15_000_000n, wallets: 1 });
  assert.deepEqual(u.markets[2], { id: 3, buys: 0, sells: 0, volume: 0n, wallets: 0 });
});
