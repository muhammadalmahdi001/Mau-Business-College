// A30 TST002 (integration) — the published OpenAPI document and the routes actually mounted must agree.
// Run: cd backend && npx --no-install tsx --test tests/lms-a30-route-contract.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-ignore — plain ESM script shared with the OpenAPI generator
import { inventory } from "../scripts/route-inventory.mjs";

const routes = (
  inventory() as { method: string; path: string; file: string; guard: string }[]
).filter((r) => !r.path.startsWith("(unmounted)"));
const spec = JSON.parse(
  readFileSync(new URL("../../docs/openapi.json", import.meta.url), "utf8"),
) as { paths: Record<string, Record<string, any>> };
// Express params become {name}; a trailing wildcard is published as {file} (see gen-openapi.mjs).
const toOpenApi = (p: string) => p.replace(/:([A-Za-z0-9_]+)/g, "{$1}").replace(/\/\*$/, "/{file}");

test("TST002: every mounted route appears in docs/openapi.json (regenerate with gen-openapi.mjs if this fails)", () => {
  const missing = routes
    .filter((r) => !spec.paths[toOpenApi(r.path)]?.[r.method.toLowerCase()])
    .map((r) => `${r.method} ${r.path}`);
  assert.deepEqual(missing, []);
});
test("TST002: openapi.json lists no route that no longer exists", () => {
  const live = new Set(routes.map((r) => `${r.method.toLowerCase()} ${toOpenApi(r.path)}`));
  const stale: string[] = [];
  for (const [p, ops] of Object.entries(spec.paths))
    for (const m of Object.keys(ops))
      if (!live.has(`${m} ${p}`)) stale.push(`${m.toUpperCase()} ${p}`);
  assert.deepEqual(stale, []);
});
test("TST002: the A30 integration routes are published", () => {
  for (const [m, p] of [
    ["post", "/api/support-kb/bridge/inbound"],
    ["get", "/api/support-kb/search"],
    ["post", "/api/rpl/track/{code}/evidence"],
    ["get", "/api/live-classes/provider-status"],
  ]) {
    assert.ok(spec.paths[p]?.[m], `${m.toUpperCase()} ${p} missing from openapi.json`);
  }
});
