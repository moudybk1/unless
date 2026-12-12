import { test } from "node:test";
import assert from "node:assert/strict";
import { scan } from "./scan.mjs";

// A fake feed: round n was recorded at time 1000 + 10n with price 100, except the rounds in `prices`.
const feed = (prices = {}, fail = () => false) => {
  const asked = [];
  const read = async (ids) => {
    asked.push(ids);
    if (fail(ids)) throw new Error("rpc down");
    return ids.map((id) => [BigInt(prices[id & 0xffffffffffffffffn] ?? 100), 1000n + 10n * (id & 0xffffffffffffffffn)]);
  };
  return { read, asked };
};
const market = { latest: 3000n, startTime: 6000n, deadline: 40_000n, threshold: 150n, above: true };

test("finds a qualifying round far behind the newest one, and only inside the window", async () => {
  // Round 400 is before startTime (round 500 opens the window); round 600 is 2,400 rounds back.
  const { read } = feed({ 400: 999, 600: 150 });
  assert.equal(await scan({}, market, read), 600n);
  assert.equal(await scan({}, { ...market, above: false, threshold: 50n }, feed({ 700: 50 }).read), 700n);
  assert.equal(await scan({}, market, feed({ 400: 999 }).read), null);
  // Round 3900 is at 40,000, the deadline; 3901 is after it.
  assert.equal(await scan({}, { ...market, latest: 4000n }, feed({ 3901: 999 }).read), null);
  assert.equal(await scan({}, { ...market, latest: 4000n }, feed({ 3900: 999 }).read), 3900n);
});

test("a failed read is thrown, and the next pass reads the same rounds again", async () => {
  let down = true;
  const { read } = feed({ 2000: 200 }, (ids) => down && ids.includes(2000n));
  const s = {};
  await assert.rejects(scan(s, market, read), /rpc down/);
  assert.ok(s.next <= 2000n);
  down = false;
  assert.equal(await scan(s, market, read), 2000n);
});

test("later passes read only new rounds", async () => {
  const { read, asked } = feed();
  const s = {};
  assert.equal(await scan(s, market, read), null);
  asked.length = 0;
  assert.equal(await scan(s, { ...market, latest: 3002n }, read), null);
  assert.deepEqual(asked, [[3001n, 3002n]]);
});

test("a feed phase that began inside the window is flagged", async () => {
  const phase = (p, round) => (p << 64n) | round;
  const s = {};
  await scan(s, { ...market, latest: phase(3n, 800n), startTime: 500n }, feed().read);
  assert.equal(s.cut, true);
  const t = {};
  await scan(t, { ...market, latest: phase(3n, 800n) }, feed().read);
  assert.equal(t.cut, false);
  assert.equal(t.next, phase(3n, 801n));
});
