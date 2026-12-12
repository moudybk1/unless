// The keeper's search through the feed rounds, apart from keeper.mjs so that keeper.test.mjs can run it.

/**
 * Looks for a feed round that resolves the market YES, oldest first, from where the last call stopped.
 * `read(ids)` returns [answer, updatedAt] for each round id and throws when the feed cannot be read.
 * `s` is the market's scan state. It moves forward only past rounds that were read, so a failed read
 * is tried again on the next call and no round in the window is skipped.
 * Returns the round id, or null when no round up to `latest` qualifies.
 */
export async function scan(s, { latest, startTime, deadline, threshold, above }, read) {
  if (s.next === undefined) {
    // Round ids restart in each Chainlink phase: phase << 64 | round, with rounds counted from 1.
    const phase = latest >> 64n;
    const first = (phase << 64n) + 1n;
    // The first round at or after startTime. Round times only go up, so this is a binary search.
    let lo = first;
    let hi = latest + 1n;
    while (lo < hi) {
      const mid = (lo + hi) / 2n;
      if ((await read([mid]))[0][1] < startTime) lo = mid + 1n;
      else hi = mid;
    }
    // Only the current phase is read. If the feed changed phase after the market opened,
    // the older rounds are not checked and `cut` stops the keeper from calling resolveNo on its own.
    s.cut = phase > 1n && lo === first;
    s.next = lo;
  }
  while (s.next <= latest) {
    const ids = [];
    for (let id = s.next; id <= latest && ids.length < 200; id++) ids.push(id);
    const rounds = await read(ids);
    for (const [i, [answer, updatedAt]] of rounds.entries())
      if (updatedAt <= deadline && answer > 0n && (above ? answer >= threshold : answer <= threshold)) return ids[i];
    s.next += BigInt(ids.length);
  }
  return null;
}
