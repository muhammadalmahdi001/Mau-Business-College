import { test } from "node:test";
import assert from "node:assert/strict";
import {
  activityFamily,
  activityCatalogue,
  familyProgress,
  unitProgress,
} from "../src/integration/sim-rules";

const at = (s: string) => new Date(s);
test("activity family comes from the first part of the dotted type", () => {
  assert.equal(activityFamily("scenario.started"), "scenario");
  assert.equal(activityFamily("Business.Decision.made"), "scenario");
  assert.equal(activityFamily("ledger.posted"), "accounting");
  assert.equal(activityFamily("trial-balance.completed"), "accounting");
  assert.equal(activityFamily("quiz.completed"), "other");
});
test("family progress counts starts and finishes separately", () => {
  const rows = [
    { activityType: "scenario.started", occurredAt: at("2026-10-01"), unitId: "u" },
    { activityType: "scenario.completed", occurredAt: at("2026-10-03"), unitId: "u" },
    { activityType: "accounting.started", occurredAt: at("2026-10-02"), unitId: "u" },
    { activityType: "ledger.posted", occurredAt: at("2026-10-04"), unitId: "u" },
  ];
  const f = familyProgress(rows);
  assert.deepEqual([f.scenario.started, f.scenario.completed], [1, 1]);
  assert.deepEqual([f.accounting.started, f.accounting.completed], [1, 0]);
  assert.equal(f.accounting.lastAt?.toISOString().slice(0, 10), "2026-10-04");
  assert.equal(unitProgress(rows, []).families.scenario.completed, 1);
});
test("catalogue carries the family", () => {
  const c = activityCatalogue([
    { activityType: "ledger.posted", occurredAt: at("2026-10-04"), unitId: "u" },
  ]);
  assert.equal(c[0].family, "accounting");
});
