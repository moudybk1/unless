import { test } from "node:test";
import assert from "node:assert/strict";
import { amount } from "./format.ts";

test("a non-zero balance below the shown decimals is never shown as 0", () => {
  assert.equal(amount(1n, 6, 2), "<0.01"); // 0.000001 USDC
  assert.equal(amount(3n, 8, 6), "<0.000001");
  assert.equal(amount(0n, 6, 2), "0");
  assert.equal(amount(1_500_000n, 6, 2), "1.5");
  assert.equal(amount(100_000_000_000n, 6, 2), "100,000");
});
