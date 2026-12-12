// Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  feesOwed,
  fullRangeReserves,
  minOut,
  rawToUsd,
  sqrtPriceX96ToRaw,
  tickToRaw,
  tradeCap,
} from "./math.ts";

const near = (a: number, b: number, eps = 1e-6) =>
  assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${a} != ${b}`);

const sqrtX96 = (raw: number) => BigInt(Math.floor(Math.sqrt(raw) * 2 ** 96));

test("document 02 example: MSTRc at $69.04", () => {
  // Stock token is currency0: raw = 69.04 * 10^6 / 10^8 = 0.6904.
  near(rawToUsd(sqrtPriceX96ToRaw(sqrtX96(0.6904)), true), 69.04);
  // USDC token is currency0: raw is the inverse, about 1.4484.
  near(1 / 0.6904, 1.4484, 1e-4);
  near(rawToUsd(sqrtPriceX96ToRaw(sqrtX96(1 / 0.6904)), false), 69.04);
});

test("tick and sqrt price agree", () => {
  const tick = Math.round(Math.log(0.6904) / Math.log(1.0001));
  near(rawToUsd(tickToRaw(tick), true), 69.04, 1e-4);
});

test("reserves, cap and tolerance", () => {
  const L = 10n ** 12n;
  const { reserve0, reserve1 } = fullRangeReserves(L, 1n << 96n); // price 1
  assert.equal(reserve0, L);
  assert.equal(reserve1, L);
  assert.equal(tradeCap(1000n), 20n);
  assert.equal(minOut(1000n), 990n);
  assert.deepEqual(fullRangeReserves(L, 0n), { reserve0: 0n, reserve1: 0n });
});

test("fees owed handles uint256 wraparound", () => {
  const max = (1n << 256n) - 1n;
  assert.equal(feesOwed(5n << 128n, 2n << 128n, 7n), 21n);
  assert.equal(feesOwed(1n << 128n, max - (1n << 128n) + 1n, 3n), 6n);
});
