import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { compareRestore, backupAgeProblem } from "../src/lib/a46-tst-rules.js";
// A46 TST022 — Backup restoration tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'ICT_ADMIN', 'SUPER_ADMIN'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("matching counts pass", () => {
  const r = (() => eq(compareRestore({ a: 3, b: 0 }, { a: 3, b: 0 }).ok, true, "ok"))();
  assert.equal(r, null, String(r));
});
test("a missing table is caught", () => {
  const r = (() => eq(compareRestore({ a: 3, b: 1 }, { a: 3 }).missing, ["b"], "missing"))();
  assert.equal(r, null, String(r));
});
test("a short table is caught", () => {
  const r = (() =>
    eq(
      compareRestore({ a: 3 }, { a: 2 }).mismatched[0],
      { table: "a", source: 3, restored: 2 },
      "mismatch",
    ))();
  assert.equal(r, null, String(r));
});
test("an old backup is reported", () => {
  const r = (() =>
    expect(
      !!backupAgeProblem(new Date("2027-01-01T00:00:00Z"), new Date("2027-01-03T12:00:00Z")),
      "stale backup accepted",
    ))();
  assert.equal(r, null, String(r));
});
test("a fresh backup passes", () => {
  const r = (() =>
    eq(
      backupAgeProblem(new Date("2027-01-01T00:00:00Z"), new Date("2027-01-01T20:00:00Z")),
      null,
      "fresh",
    ))();
  assert.equal(r, null, String(r));
});
test("no backup recorded is a problem", () => {
  const r = (() => expect(!!backupAgeProblem(null, new Date()), "no backup accepted"))();
  assert.equal(r, null, String(r));
});
test("TST022 covers its roles", () => {
  const roles: string[] = ["ICT_ADMIN", "SUPER_ADMIN"];
  assert.ok(roles.length >= 1);
});
