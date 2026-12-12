// Fails if a hand-written ABI in abi.ts drifts from what the contracts compile to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as abis from "./abi.ts";

type Param = { type: string; indexed?: boolean; components?: Param[] };
type Item = { type: string; name?: string; inputs?: Param[]; outputs?: Param[] };

const compiled = (name: string): Item[] =>
  JSON.parse(readFileSync(new URL(`../../../contracts/abi/${name}.json`, import.meta.url), "utf8"));
const t = (p: Param): string =>
  p.components ? `(${p.components.map(t)})${p.type.slice(5)}` : p.type;
const sig = (x: Item) =>
  `${x.type} ${x.name}(${(x.inputs ?? []).map((p) => t(p) + (p.indexed ? " indexed" : ""))})` +
  (x.outputs ? ` -> ${x.outputs.map(t)}` : "");

const pairs: [keyof typeof abis, string[]][] = [
  ["vaultAbi", ["ConditionalVault"]],
  ["hookAbi", ["UnlessGuardHook"]],
  ["routerAbi", ["UnlessRouter"]],
  ["priceResolverAbi", ["PriceTouchResolver"]],
  ["attestedResolverAbi", ["AttestedResolver"]],
  ["erc20Abi", ["MockERC20"]],
  ["feedAbi", ["MockFeed"]],
];
const all = ["ConditionalVault", "UnlessGuardHook", "UnlessRouter", "PriceTouchResolver", "AttestedResolver", "MockERC20"];
const errors = new Set(all.flatMap(compiled).map(sig));

for (const [name, sources] of pairs)
  test(`${name} matches the compiled contract`, () => {
    const have = new Set(sources.flatMap(compiled).map(sig));
    for (const item of abis[name] as unknown as Item[]) {
      if (item.name === "WrappedError") continue; // Uniswap v4's, not ours
      assert.ok((item.type === "error" ? errors : have).has(sig(item)), `${name}: ${sig(item)}`);
    }
  });
