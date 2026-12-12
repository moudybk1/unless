import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { NextRequest } from "next/server.js";

// Next's bundler resolves "next/server"; plain Node needs the file name.
registerHooks({ resolve: (spec, ctx, next) => next(spec === "next/server" ? "next/server.js" : spec, ctx) });
const { middleware } = await import("./middleware.ts");

const status = (headers) =>
  middleware(new NextRequest("https://unless.test/markets", { headers }))?.status;

test("a US visitor is blocked whichever host header says so, and a second header cannot undo it", () => {
  assert.equal(status({ "cf-ipcountry": "US" }), 451);
  assert.equal(status({ "x-vercel-ip-country": "us" }), 451);
  assert.equal(status({ "cf-ipcountry": "US", "x-vercel-ip-country": "ID" }), 451);
  assert.equal(status({ "x-vercel-ip-country": "US", "cf-ipcountry": "ID" }), 451);
});

test("other visitors pass", () => {
  assert.equal(status({ "cf-ipcountry": "ID" }), undefined);
  assert.equal(status({}), undefined);
});
