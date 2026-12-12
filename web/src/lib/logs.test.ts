import { test } from "node:test";
import assert from "node:assert/strict";
import { logsSince } from "./logs.ts";

// A fake RPC that rejects windows over `limit` blocks and returns one "log" per block.
const rpc = (limit: bigint, calls: [bigint, bigint][]) => async (from: bigint, to: bigint) => {
  calls.push([from, to]);
  if (to - from + 1n > limit) throw new Error("block range too large");
  const out: bigint[] = [];
  for (let b = from; b <= to; b++) out.push(b);
  return out;
};

test("reads every block once, in windows the RPC accepts, then only new blocks", async () => {
  const calls: [bigint, bigint][] = [];
  const first = await logsSince("k", 100n, 30_099n, rpc(3_000n, calls));
  assert.equal(first.length, 30_000);
  assert.deepEqual(first.slice(0, 2), [100n, 101n]);
  assert.equal(first.at(-1), 30_099n);

  calls.length = 0;
  const next = await logsSince("k", 100n, 30_105n, rpc(3_000n, calls));
  assert.deepEqual(calls, [[30_100n, 30_105n]]);
  assert.equal(next.length, 30_006);
});

test("a node a few blocks behind gets the cached logs and reads nothing", async () => {
  const calls: [bigint, bigint][] = [];
  await logsSince("lag", 0n, 50n, rpc(10n ** 6n, calls));
  calls.length = 0;
  assert.equal((await logsSince("lag", 0n, 48n, rpc(10n ** 6n, calls))).length, 51);
  assert.deepEqual(calls, []);
  assert.equal((await logsSince("lag", 0n, 52n, rpc(10n ** 6n, calls))).length, 53);
  assert.deepEqual(calls, [[51n, 52n]]);
});

test("a restarted chain, deployed at another block, is read again from the start", async () => {
  await logsSince("r", 0n, 50n, rpc(10n ** 6n, []));
  const again = await logsSince("r", 40n, 49n, rpc(10n ** 6n, []));
  assert.equal(again.length, 10);
});

test("a failure that is not about the range is thrown", async () => {
  await assert.rejects(logsSince("x", 0n, 10n, async () => { throw new Error("down"); }), /down/);
});
