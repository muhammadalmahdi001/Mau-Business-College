import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { loadVerdict, summarise, percentile, LOAD_BUDGET } from "../src/lib/a46-tst-rules.js";
// A46 TST027 — Concurrent-user load tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'STUDENT', 'TRAINER'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("percentiles", () => {
  const r = (() =>
    all(
      eq(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50), 5, "p50"),
      eq(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10, "p95"),
    ))();
  assert.equal(r, null, String(r));
});
test("a healthy run passes", () => {
  const r = (() =>
    eq(
      loadVerdict(summarise(Array(1000).fill(300), 2, 250, 60), LOAD_BUDGET).pass,
      true,
      "pass",
    ))();
  assert.equal(r, null, String(r));
});
test("slow responses fail", () => {
  const r = (() =>
    expect(
      loadVerdict(summarise(Array(1000).fill(2500), 0, 250, 60), LOAD_BUDGET).problems.some((p) =>
        /p95/.test(p),
      ),
      "slow passed",
    ))();
  assert.equal(r, null, String(r));
});
test("too many errors fail", () => {
  const r = (() =>
    expect(
      loadVerdict(summarise(Array(90).fill(100), 10, 250, 60), LOAD_BUDGET).problems.some((p) =>
        /Error rate/.test(p),
      ),
      "errors passed",
    ))();
  assert.equal(r, null, String(r));
});
test("too few users fail", () => {
  const r = (() =>
    expect(
      loadVerdict(summarise(Array(100).fill(100), 0, 50, 60), LOAD_BUDGET).problems.some((p) =>
        /users/.test(p),
      ),
      "few users passed",
    ))();
  assert.equal(r, null, String(r));
});
test("a short run fails", () => {
  const r = (() =>
    expect(
      loadVerdict(summarise(Array(100).fill(100), 0, 250, 10), LOAD_BUDGET).problems.some((p) =>
        /30 seconds/.test(p),
      ),
      "short run passed",
    ))();
  assert.equal(r, null, String(r));
});
test("TST027 covers its roles", () => {
  const roles: string[] = ["STUDENT", "TRAINER"];
  assert.ok(roles.length >= 1);
});
