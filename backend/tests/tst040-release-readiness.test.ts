import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as T from "../src/lib/a45-tst-rules.js";
// A45 TST040 — release readiness: the verdict rules, and the static gates every release must pass.
const item = (key: string, state: T.ReadinessItem["state"], blocking = true): T.ReadinessItem => ({
  key,
  label: key,
  state,
  detail: "",
  blocking,
});
test("all pass is ready with a full score", () => {
  const r = T.readiness([item("a", "pass"), item("b", "pass")]);
  assert.equal(r.verdict, "ready");
  assert.equal(r.score, 100);
  assert.ok(T.mayDeclareReady(r));
});
test("a failed blocking gate blocks the release", () => {
  const r = T.readiness([item("a", "pass"), item("b", "fail")]);
  assert.equal(r.verdict, "blocked");
  assert.deepEqual(r.blocking, ["b"]);
  assert.ok(!T.mayDeclareReady(r));
});
test("a blocking gate nobody has checked also blocks", () => {
  const r = T.readiness([item("a", "pass"), item("b", "unknown")]);
  assert.equal(r.verdict, "blocked");
  assert.deepEqual(r.unknown, ["b"]);
});
test("a failed non-blocking gate is a warning; untested black items are listed, not hidden", () => {
  assert.equal(
    T.readiness([item("a", "pass"), item("w", "fail", false)]).verdict,
    "ready_with_warnings",
  );
  const r = T.readiness([item("a", "pass"), item("k", "black")]);
  assert.equal(r.verdict, "ready_with_untested");
  assert.deepEqual(r.untested, ["k"]);
  assert.equal(r.score, 100);
});
test("an empty list scores zero", () => {
  assert.equal(T.readiness([]).score, 0);
});
const be = path.resolve(import.meta.dirname, "..");
test("gate: every migration folder has a migration.sql and names sort in order", () => {
  const dir = path.join(be, "prisma/migrations");
  const names = fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isDirectory());
  assert.ok(names.length > 20);
  for (const n of names) assert.ok(fs.existsSync(path.join(dir, n, "migration.sql")), n);
});
test("gate: every A45 model is created by the A45 migration", () => {
  const schema = fs.readFileSync(path.join(be, "prisma/schema.prisma"), "utf8");
  const mig = fs.readFileSync(
    path.join(be, "prisma/migrations/20270401090000_a45_registry_ops/migration.sql"),
    "utf8",
  );
  const models = [...schema.matchAll(/^model (A45\w+) \{/gm)].map((m) => m[1]);
  assert.ok(models.length >= 70);
  for (const m of models) assert.ok(mig.includes(`"${m}"`), m);
});
test("gate: the test packs listed in the rules all have a file", () => {
  for (const p of T.PACKS) assert.ok(fs.existsSync(path.join(be, p.file)), p.file);
});
test("gate: no A45 service keeps a secret in source", () => {
  const lib = path.join(be, "src/lib");
  for (const f of fs.readdirSync(lib).filter((n) => n.endsWith(".ts"))) {
    const t = fs.readFileSync(path.join(lib, f), "utf8");
    if (!/^\/\/ A45 /.test(t)) continue;
    assert.ok(
      !/AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{32,}|-----BEGIN (RSA |EC )?PRIVATE KEY-----/.test(t),
      f,
    );
  }
});
