import { test } from "node:test";
import assert from "node:assert/strict";
import { pickTokenData } from "./tokens.ts";

// Two rows as the API returned them on 10 Dec 2026 (trimmed), plus one with no usable NAV.
test("picks NAV, update time and multiplier for the wanted tokens only", () => {
  const rows = [
    { contract_address: "0xb2000000000000000000004884b426556b92883d", symbol: "MSTRc", multiplier: 1, nav_price: 70.895, nav_price_updated_at: "2026-12-09T23:42:41Z" },
    { contract_address: "0xb2000000000000000000001e800a7f5189430cD0", symbol: "TSLAc", multiplier: 1, nav_price: 0 },
    { contract_address: "0xb200000000000000000000000000000000000001", symbol: "OTHER", multiplier: 2, nav_price: 5 },
  ];
  const want = new Map([
    ["0xb2000000000000000000004884b426556b92883d", "MSTRc"],
    ["0xb2000000000000000000001e800a7f5189430cd0", "TSLAc"],
  ]);
  assert.deepEqual(pickTokenData(rows, want), {
    MSTRc: { navPrice: 70.895, navUpdatedAt: 1796859761, multiplier: 1 },
    TSLAc: { navPrice: null, navUpdatedAt: null, multiplier: 1 },
  });
});
