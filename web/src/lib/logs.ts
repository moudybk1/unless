// eth_getLogs from a start block to the head in block windows the RPC accepts. RPCs cap the block
// range of one call, so a single call over months of Base blocks is rejected.

const FIRST_STEP = 10_000n; // a common provider limit; halved each time the RPC rejects a window
const MIN_STEP = 100n; // below this a failure is not about the range, so it is thrown
const cache = new Map<string, { from: bigint; to: bigint; logs: unknown[] }>();

/**
 * Reads logs over [fromBlock, latest] with `get` and remembers them under `key`, so the next call
 * reads only the blocks after the last one it saw.
 * Windows are read one after another; an indexer is the upgrade once a deployment is months old.
 */
export async function logsSince<T>(
  key: string,
  fromBlock: bigint,
  latest: bigint,
  get: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>,
): Promise<T[]> {
  const c = cache.get(key) as { from: bigint; to: bigint; logs: T[] } | undefined;
  // A restarted sandbox deploys at another block: what was read from the old chain is dropped.
  const hit = c && c.from === fromBlock ? c : undefined;
  // A node a few blocks behind the one that answered last time has nothing new.
  if (hit && latest <= hit.to) return hit.logs;
  const logs = hit ? [...hit.logs] : [];
  let step = FIRST_STEP;
  for (let from = hit ? hit.to + 1n : fromBlock; from <= latest; ) {
    const to = from + step - 1n < latest ? from + step - 1n : latest;
    try {
      logs.push(...(await get(from, to)));
      from = to + 1n;
    } catch (e) {
      if (step <= MIN_STEP) throw e;
      step /= 2n;
    }
  }
  cache.set(key, { from: fromBlock, to: latest, logs });
  return logs;
}
