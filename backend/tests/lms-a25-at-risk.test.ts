import test from "node:test";
import assert from "node:assert/strict";
import {
  alertMessage,
  clampThresholds,
  evaluateLearner,
  inactivity,
  latestDate,
  mayViewRiskAlerts,
  missingWork,
  riskCounts,
  riskScopeCourseIds,
  sortRisk,
  type RiskAssignment,
} from "../src/lib/at-risk-rules.js";

const now = new Date("2026-10-24T09:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);
const asg = (id: string, due: string, o: Partial<RiskAssignment> = {}): RiskAssignment => ({
  id,
  title: `A-${id}`,
  dueAt: d(due),
  releaseAt: null,
  status: "PUBLISHED",
  ...o,
});
const t = { inactiveDays: 12, missingWorkMin: 1 };
const stu = {
  studentId: "s1",
  fullName: "Amina K",
  studentNumber: "N1",
  enrolledAt: d("2026-08-01"),
};

test("ANA014: overdue with no hand-in is missing; drafts, unpublished, unreleased and future work are not", () => {
  const m = missingWork({
    assignments: [
      asg("a", "2026-10-01"),
      asg("b", "2026-10-02", { status: "DRAFT" }),
      asg("c", "2026-10-03", { releaseAt: d("2026-11-01") }),
      asg("d", "2026-12-01"),
      asg("e", "2026-10-04"),
    ],
    handedIn: new Set(["e"]),
    now,
  });
  assert.deepEqual(
    m.map((x) => x.assignmentId),
    ["a"],
  );
  assert.equal(m[0].daysLate, 23);
});
test("ANA014: an approved extension moves the due date", () => {
  const ext = new Map([["a", d("2026-11-05")]]);
  assert.equal(
    missingWork({ assignments: [asg("a", "2026-10-01")], handedIn: new Set(), extended: ext, now })
      .length,
    0,
  );
});
test("ANA015: inactivity uses the latest activity and the threshold", () => {
  assert.equal(
    inactivity({ lastActive: d("2026-10-10"), enrolledAt: d("2026-08-01"), now, days: 12 })
      .inactive,
    true,
  );
  assert.equal(
    inactivity({ lastActive: d("2026-10-15"), enrolledAt: d("2026-08-01"), now, days: 12 })
      .inactive,
    false,
  );
  assert.equal(
    inactivity({ lastActive: d("2026-10-15"), enrolledAt: d("2026-08-01"), now, days: 7 }).inactive,
    true,
  );
  assert.equal(
    latestDate(d("2026-10-01"), null, d("2026-10-09"), undefined)?.toISOString().slice(0, 10),
    "2026-10-09",
  );
});
test("ANA015: never active, enrolled recently = grace; enrolled long ago = flagged with no days figure", () => {
  assert.equal(
    inactivity({ lastActive: null, enrolledAt: d("2026-10-20"), now, days: 12 }).inactive,
    false,
  );
  const r = inactivity({ lastActive: null, enrolledAt: d("2026-08-01"), now, days: 12 });
  assert.equal(r.inactive, true);
  assert.equal(r.daysInactive, null);
});
test("DASH027: both signals = high; none = no row; threshold on missing items respected", () => {
  const both = evaluateLearner({
    student: stu,
    lastActive: d("2026-09-01"),
    assignments: [asg("a", "2026-10-01")],
    handedIn: new Set(),
    now,
    t,
  });
  assert.equal(both?.severity, "high");
  assert.deepEqual(both?.signals, ["missing_work", "inactive"]);
  assert.equal(
    evaluateLearner({
      student: stu,
      lastActive: d("2026-10-23"),
      assignments: [asg("a", "2026-10-01")],
      handedIn: new Set(["a"]),
      now,
      t,
    }),
    null,
  );
  assert.equal(
    evaluateLearner({
      student: stu,
      lastActive: d("2026-10-23"),
      assignments: [asg("a", "2026-10-01")],
      handedIn: new Set(),
      now,
      t: { ...t, missingWorkMin: 2 },
    }),
    null,
  );
});
test("DASH027: scope - trainer sees only own live courses, oversight all, learners none", () => {
  assert.deepEqual(riskScopeCourseIds("TRAINER", ["c1", "c2", "c9"], ["c1", "c2", "c3"]), [
    "c1",
    "c2",
  ]);
  assert.deepEqual(riskScopeCourseIds("PRINCIPAL", [], ["c1", "c3"]), ["c1", "c3"]);
  assert.deepEqual(riskScopeCourseIds("STUDENT", ["c1"], ["c1"]), []);
  assert.equal(mayViewRiskAlerts("AUDITOR"), false);
  assert.equal(mayViewRiskAlerts("TRAINER"), true);
});
test("settings: thresholds are clamped and corrupt input falls back", () => {
  assert.deepEqual(clampThresholds({ inactiveDays: 1, missingWorkMin: 99 }), {
    inactiveDays: 3,
    missingWorkMin: 10,
  });
  assert.deepEqual(clampThresholds({ inactiveDays: "20" }), {
    inactiveDays: 20,
    missingWorkMin: 1,
  });
  assert.deepEqual(clampThresholds("junk"), { inactiveDays: 12, missingWorkMin: 1 });
});
test("AI035: sorted worst first; alert text carries counts and no names", () => {
  const a = evaluateLearner({
    student: { ...stu, studentId: "x", fullName: "Zed" },
    lastActive: d("2026-10-23"),
    assignments: [asg("a", "2026-10-01")],
    handedIn: new Set(),
    now,
    t,
  })!;
  const b = evaluateLearner({
    student: stu,
    lastActive: d("2026-09-01"),
    assignments: [asg("a", "2026-10-01")],
    handedIn: new Set(),
    now,
    t,
  })!;
  assert.deepEqual(
    sortRisk([a, b]).map((r) => r.studentId),
    ["s1", "x"],
  );
  const c = riskCounts([a, b]);
  assert.deepEqual(c, { learners: 2, missingWork: 2, inactive: 1, both: 1 });
  const m = alertMessage("Marketing 101", c, t)!;
  assert.match(m.body, /2 learner/);
  assert.doesNotMatch(m.body, /Zed|Amina/);
  assert.equal(alertMessage("X", riskCounts([]), t), null);
});

test("settings default matches RISK_DEFAULTS (source check; settings.ts needs Prisma to load)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/lib/settings.ts", import.meta.url), "utf8");
  assert.match(src, /"risk\.thresholds": \{ inactiveDays: 12, missingWorkMin: 1 \}/);
});
