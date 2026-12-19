import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  buildRequest,
  asRows,
  pickColumns,
  cell,
  coerce,
  isAutoLoad,
} from "../../frontend/src/lib/workspace-render.ts";
// A47 — the workspace screens: request building, reply shaping, and that every catalogue operation is a real route.
const root = path.resolve(import.meta.dirname, "../..");
const dir = path.join(root, "frontend/src/lib/workspace");
const spec = JSON.parse(fs.readFileSync(path.join(root, "docs/openapi.json"), "utf8"))
  .paths as Record<string, Record<string, unknown>>;
const norm = (p: string) => p.replace(/\{[^}]+\}|:\w+/g, "{}");
const ops = new Set<string>();
for (const [p, v] of Object.entries(spec))
  for (const m of Object.keys(v)) ops.add(m.toUpperCase() + " " + norm(p));
test("every workspace operation exists in openapi", () => {
  let n = 0;
  const bad: string[] = [];
  for (const f of fs.readdirSync(dir)) {
    const t = fs.readFileSync(path.join(dir, f), "utf8");
    const j = JSON.parse(t.slice(t.indexOf("= [") + 2, t.lastIndexOf(";\nexport")));
    for (const s of j)
      for (const o of s.ops) {
        n++;
        if (!ops.has(o.m + " " + norm(o.p))) bad.push(o.m + " " + o.p);
      }
  }
  // gen-openapi.mjs does not list a few direct `R.get(...)` routes (mob43/44, col44, dev44, live43 ics); they exist in the routers. Anything beyond them is a catalogue bug.
  const known = /registry-(mob4[34]|col44|dev44|live43)\//;
  assert.ok(n > 2000);
  assert.deepEqual(
    bad.filter((b) => !known.test(b)),
    [],
  );
});
test("buildRequest fills path, query and body, and refuses missing required input", () => {
  const op = {
    m: "POST",
    p: "/api/x/items/:id/close",
    l: "Close",
    r: "",
    pt: ["admin"],
    f: [
      { name: "id", label: "Id", kind: "text", at: "path", req: true },
      { name: "n", label: "N", kind: "number", at: "body", req: true },
      { name: "on", label: "On", kind: "bool", at: "body", req: false },
      { name: "q", label: "Q", kind: "text", at: "query", req: false },
    ],
  } as never;
  const r = buildRequest(op, { id: "a b", n: "3", q: "z" });
  assert.equal(r.url, "/x/items/a%20b/close?q=z");
  assert.deepEqual(JSON.parse(String(r.init!.body)), { n: 3, on: false });
  assert.equal(buildRequest(op, { n: "1" }, "r9").url, "/x/items/r9/close");
  assert.throws(() => buildRequest(op, { id: "1" }), /N is required/);
  assert.throws(() => buildRequest(op, { id: "1", n: "x" }), /must be a number/);
});
test("coerce and cell", () => {
  assert.throws(
    () => coerce({ name: "j", label: "J", kind: "json", at: "body", req: true }, "{"),
    /not valid JSON/,
  );
  assert.equal(cell(null), "—");
  assert.equal(cell(true), "Yes");
  assert.equal(cell([1, 2]), "2 items");
});
test("replies: lists unwrap, secrets are not shown, auto-load means a read with nothing required", () => {
  assert.equal(asRows({ items: [{ id: 1, title: "a" }], total: 1 })!.length, 1);
  assert.equal(asRows({ a: 1 }), null);
  assert.deepEqual(
    pickColumns([{ id: 1, title: "T", passwordHash: "x", status: "ok", apiToken: "y" }]),
    ["title", "status"],
  );
  assert.equal(isAutoLoad({ m: "GET", p: "/x", l: "", r: "", pt: [], f: [] } as never), true);
});
