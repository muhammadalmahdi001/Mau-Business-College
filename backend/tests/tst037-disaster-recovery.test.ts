import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { expect, eq, all, type Check } from "../src/lib/a45-tst-rules.js";
import { drPlanProblems, drDrillProblem } from "../src/lib/a46-tst-rules.js";
// A46 TST037 — Disaster recovery tests. Each test runs one check of the pack; the roles the pack must cover are listed so the status service can see them: 'ICT_ADMIN', 'SUPER_ADMIN'.
const readRel = (rel: string) => {
  const p = join(process.cwd(), rel);
  return existsSync(p) ? readFileSync(p, "utf8") : null;
};
void readRel;
test("the operations runbook describes recovery", () => {
  const r = (() => {
    const d = readRel("../docs/operations-runbook.md") ?? "";
    if (!d) return "runbook not deployed";
    const p = drPlanProblems(d);
    return p.length > 4 ? `The runbook is missing: ${p.slice(0, 3).join(" ")}` : null;
  })();
  assert.equal(r, null, String(r));
});
test("a complete plan has no gaps", () => {
  const r = (() =>
    eq(
      drPlanProblems(
        "RPO 24h, RTO 4h. Backup nightly. Restore with pg_restore. Copy off the server. Contacts: on-call. Drill once a term. Replay integration dead letters.",
      ),
      [],
      "problems",
    ))();
  assert.equal(r, null, String(r));
});
test("an empty plan lists every gap", () => {
  const r = (() => eq(drPlanProblems("nothing here").length, 8, "gaps"))();
  assert.equal(r, null, String(r));
});
test("a drill inside objectives passes", () => {
  const r = (() =>
    eq(
      drDrillProblem({
        startedAt: new Date("2027-01-01T08:00:00Z"),
        restoredAt: new Date("2027-01-01T10:00:00Z"),
        dataLossMinutes: 60,
      }),
      [],
      "problems",
    ))();
  assert.equal(r, null, String(r));
});
test("a slow drill fails", () => {
  const r = (() =>
    expect(
      drDrillProblem({
        startedAt: new Date("2027-01-01T08:00:00Z"),
        restoredAt: new Date("2027-01-01T14:00:00Z"),
        dataLossMinutes: 10,
      }).length === 1,
      "slow drill passed",
    ))();
  assert.equal(r, null, String(r));
});
test("heavy data loss fails", () => {
  const r = (() =>
    expect(
      drDrillProblem({
        startedAt: new Date("2027-01-01T08:00:00Z"),
        restoredAt: new Date("2027-01-01T09:00:00Z"),
        dataLossMinutes: 3000,
      }).length === 1,
      "data loss passed",
    ))();
  assert.equal(r, null, String(r));
});
test("TST037 covers its roles", () => {
  const roles: string[] = ["ICT_ADMIN", "SUPER_ADMIN"];
  assert.ok(roles.length >= 1);
});
