import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-ignore — plain ESM script shared with the OpenAPI generator
import { inventory } from "../scripts/route-inventory.mjs";

const routes = inventory() as { method: string; path: string; file: string; guard: string }[];

test("every route file is mounted, so nothing is missing from the published API schema", () => {
  const unmounted = routes.filter((r) => r.path.startsWith("(unmounted)")).map((r) => r.file);
  assert.deepEqual([...new Set(unmounted)], []);
});

test("A19/A20 routers appear in the inventory", () => {
  for (const p of [
    "/api/data-import/preview",
    "/api/admin-overview/audit",
    "/api/access-review",
    "/api/notifications/broadcast/preview",
  ]) {
    assert.ok(
      routes.some((r) => r.path.startsWith(p)),
      `${p} missing`,
    );
  }
});

test("docs/openapi.json lists every inventoried path", () => {
  const doc = JSON.parse(readFileSync(new URL("../../docs/openapi.json", import.meta.url), "utf8"));
  const missing = routes
    .filter((r) => r.path.startsWith("/api"))
    .map((r) => r.path.replace(/:(\w+)/g, "{$1}").replace(/\/\*$/, "/{file}"))
    .filter((p) => !doc.paths[p]);
  assert.deepEqual([...new Set(missing)], []);
});
