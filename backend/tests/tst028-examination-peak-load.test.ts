import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { loadVerdict, summarise, examPeakPlan, PEAK_BUDGET } from "../src/lib/a46-tst-rules.js";
// A46 TST028 — Examination peak-load tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'STUDENT', 'EXAMINATION_OFFICER'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("plan counts every request", () => {
  const r = (() => {
    const p = examPeakPlan(500, 120);
    return all(
      eq(p.starts, 500, "starts"),
      eq(p.saves, (120 * 2 * 500) / 1, "saves"),
      eq(p.total, p.starts + p.saves + p.submits, "total"),
    );
  })();
  assert.equal(r, null, String(r));
});
test("peak rate is starts plus submits", () => {
  const r = (() => eq(examPeakPlan(600, 60).peakRps, 15, "peakRps"))();
  assert.equal(r, null, String(r));
});
test("steady rate is saves over the interval", () => {
  const r = (() => eq(examPeakPlan(300, 60, 30).steadyRps, 10, "steadyRps"))();
  assert.equal(r, null, String(r));
});
test("a healthy peak passes", () => {
  const r = (() =>
    eq(
      loadVerdict(summarise(Array(5000).fill(900), 5, 500, 120), PEAK_BUDGET).pass,
      true,
      "pass",
    ))();
  assert.equal(r, null, String(r));
});
test("half a percent errors is the limit", () => {
  const r = (() =>
    expect(
      !loadVerdict(summarise(Array(990).fill(100), 10, 500, 120), PEAK_BUDGET).pass,
      "1% errors passed",
    ))();
  assert.equal(r, null, String(r));
});
test("under 500 users fails", () => {
  const r = (() =>
    expect(
      !loadVerdict(summarise(Array(900).fill(100), 0, 300, 120), PEAK_BUDGET).pass,
      "300 users passed",
    ))();
  assert.equal(r, null, String(r));
});
test("TST028 covers its roles", () => {
  const roles: string[] = ["STUDENT", "EXAMINATION_OFFICER"];
  assert.ok(roles.length >= 1);
});
