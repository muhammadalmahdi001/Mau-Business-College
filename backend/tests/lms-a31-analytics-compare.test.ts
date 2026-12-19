import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/analytics-compare-rules.ts";
const row = (
  group: string,
  studentId: string,
  status = "completed",
  p = 8,
  t = 10,
  score: number | null = 70,
): R.Row => ({
  group,
  groupLabel: group,
  studentId,
  status,
  attendancePresent: p,
  attendanceTotal: t,
  scorePercent: score,
});
const many = (g: string, n: number, status = "completed", score: number | null = 70, p = 8) =>
  Array.from({ length: n }, (_, i) => row(g, `${g}${i}`, status, p, 10, score));
const T = R.DEFAULT_THRESHOLDS;
test("ANA029: thresholds validate and merge over defaults", () => {
  assert.equal(R.checkThresholds({ minGroupSize: 5, lowAttendancePercent: 80 }), null);
  assert.match(R.checkThresholds({ minGroupSize: 2 })!, /3 to 50/);
  assert.match(R.checkThresholds({ lowAttendancePercent: 120 })!, /0 and 100/);
  assert.deepEqual(R.mergeThresholds({ lowAttendancePercent: 60 }), {
    ...T,
    lowAttendancePercent: 60,
  });
  assert.deepEqual(R.mergeThresholds(null), T);
});
test("ANA030-033: filters parse and reject bad ranges", () => {
  const now = new Date("2026-10-26T10:00:00Z");
  assert.equal(
    R.parseFilters(
      { from: "2026-01-01", to: "2026-06-30", programmeId: "p1", intake: "2026-JAN" },
      now,
    ).problem,
    null,
  );
  assert.equal(
    R.parseFilters({ from: "2026-01-01", to: "2026-06-30", programmeId: "p1" }, now).filters
      .programmeId,
    "p1",
  );
  assert.match(R.parseFilters({ from: "nope" }, now).problem!, /not valid/);
  assert.match(R.parseFilters({ from: "2026-06-01", to: "2026-01-01" }, now).problem!, /before/);
  assert.match(R.parseFilters({ to: "2030-01-01" }, now).problem!, /future/);
  assert.match(
    R.parseFilters({ from: "2010-01-01", to: "2026-01-01" }, now).problem!,
    /five years/,
  );
});
test("ANA018/019: group metrics and flags", () => {
  const m = R.metricsOf([
    ...many("A", 4, "completed", 80, 9),
    ...many("A2", 1, "failed", 40, 5),
    ...many("A3", 1, "in_progress", null, 9),
  ]);
  assert.equal(m.students, 6);
  assert.equal(m.completionRate, 80);
  assert.equal(m.avgScorePercent, 72);
  assert.equal(m.inProgress, 1);
  assert.deepEqual(
    R.flagsFor({ ...m, attendancePercent: 60, avgScorePercent: 40, completionRate: 50 }, T),
    ["low_attendance", "at_risk_scores", "low_completion"],
  );
  assert.deepEqual(
    R.flagsFor({ ...m, attendancePercent: null, avgScorePercent: null, completionRate: null }, T),
    [],
  );
});
test("ANA035: groups below the threshold are never shown alone; pooling only when the pool is large enough", () => {
  const rows = [...many("big", 6), ...many("tiny1", 2), ...many("tiny2", 2)];
  const r = R.compareGroups(rows, T);
  assert.deepEqual(
    r.groups.map((g) => g.label),
    ["big"],
  );
  assert.equal(r.hiddenGroups, 2);
  const r2 = R.compareGroups([...many("big", 6), ...many("t1", 3), ...many("t2", 3)], T);
  assert.deepEqual(
    r2.groups.map((g) => g.key),
    ["big", "__other"],
  );
  assert.equal(r2.hiddenGroups, 0);
  assert.equal(r2.groups[1].n, 6);
  assert.equal(R.compareGroups(many("solo", 2), T).groups.length, 0);
  const sp = R.spread(
    R.compareGroups([...many("good", 5), ...many("bad", 5, "failed", 30)], T).groups,
  );
  assert.equal(sp.score!.best.label, "good");
  assert.equal(sp.score!.gap, 40);
});
test("ANA045: access log entries keep filters but no student data", () => {
  const e = R.accessLogEntry("cohorts", { programmeId: "p1" }, 3);
  assert.equal(e.view, "cohorts");
  assert.equal(e.filters.programmeId, "p1");
  assert.equal(R.accessLogEntry("x", {}, 0).view, "other");
});
