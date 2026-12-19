import { test } from "node:test";
import assert from "node:assert/strict";
import {
  attainmentRows,
  coverageRows,
  effectivenessRows,
  groupUsage,
  moderationRows,
  resourceUsageRows,
  studentLearningRows,
  A28_ENTITY_ROLES,
} from "../src/lib/institution-report-rules-a28";
import { entityRoleProblem } from "../src/lib/institution-report-rules";

test("resource usage groups views and sorts", () => {
  const names = new Map([
    ["l1", { course: "C", resource: "Intro" }],
    ["l2", { course: "C", resource: "Ratios" }],
  ]);
  const rows = resourceUsageRows(
    groupUsage(
      [
        { resourceId: "l1", userId: "a" },
        { resourceId: "l1", userId: "a" },
        { resourceId: "l2", userId: "b" },
      ],
      names,
      "Lesson",
    ),
  );
  assert.equal(rows[0].Resource, "Intro");
  assert.equal(rows[0]["Views / downloads"], 2);
  assert.equal(rows[0]["Distinct users"], 1);
});
test("moderation counts divergence over 15% and amendments", () => {
  const r = moderationRows([
    {
      title: "T",
      course: "C",
      totalMarks: 100,
      submissions: 2,
      marks: [
        { submissionId: "s1", markerNumber: 1, score: 40 },
        { submissionId: "s1", markerNumber: 2, score: 70 },
        { submissionId: "s2", markerNumber: 1, score: 50 },
        { submissionId: "s2", markerNumber: 2, score: 55 },
      ],
      amendments: [{ status: "pending" }, { status: "approved" }],
      externalOutcome: null,
      resultsApproved: false,
      published: false,
    },
  ])[0];
  assert.equal(r["Double-marked"], 2);
  assert.equal(r["Divergent (>15% of total)"], 1);
  assert.equal(r["Avg mark gap"], 17.5);
  assert.equal(r["Amendments pending"], 1);
  assert.equal(r["External moderation"], "Not reviewed");
});
test("coverage matches outcomes case-insensitively, ignores unpublished lessons", () => {
  const r = coverageRows([
    {
      code: "U1",
      title: "Unit",
      outcomes: ["Prepare a budget", "Explain ratios"],
      lessons: [
        { outcomesCovered: ["prepare a budget"], isPublished: true },
        { outcomesCovered: ["Explain ratios"], isPublished: false },
      ],
    },
  ])[0];
  assert.equal(r["Coverage %"], 50);
  assert.equal(r["Not yet covered"], "Explain ratios");
});
test("attainment holds back groups under 5 students", () => {
  const mk = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      unit: "U",
      outcome: "LO1",
      level: "apply",
      studentId: `s${i}`,
      fraction: i % 2 ? 0.9 : 0.2,
    }));
  assert.equal(attainmentRows(mk(4)).length, 1);
  assert.match(String(attainmentRows(mk(4))[0].Unit), /held back/);
  const ok = attainmentRows(mk(6))[0];
  assert.equal(ok.Students, 6);
  assert.equal(ok["Attained (>= 50%) %"], 50);
});
test("student learning and effectiveness suppress small groups", () => {
  assert.match(
    String(
      studentLearningRows([
        {
          course: "A",
          enrolled: 3,
          activeViewers: 3,
          lessonsTotal: 4,
          completions: 6,
          avgScorePct: 60,
        },
      ])[0].Course,
    ),
    /held back/,
  );
  const rows = studentLearningRows([
    {
      course: "A",
      enrolled: 10,
      activeViewers: 5,
      lessonsTotal: 4,
      completions: 20,
      avgScorePct: null,
    },
  ]);
  assert.equal(rows[0]["Engagement %"], 50);
  assert.equal(rows[0]["Average lesson completion %"], 50);
  const eff = effectivenessRows(
    Array.from({ length: 6 }, (_, i) => ({
      programme: "P",
      studentId: `s${i}`,
      scorePct: i < 3 ? 70 : 30,
      passMark: 50,
    })),
  );
  assert.equal(eff[0]["Pass rate %"], 50);
});
test("role gates", () => {
  assert.equal(entityRoleProblem("moderation", "EXAMINATION_OFFICER", true), null);
  assert.ok(entityRoleProblem("moderation", "REGISTRAR", true));
  assert.ok(entityRoleProblem("resource-usage", "TRAINER", true));
  assert.equal(Object.keys(A28_ENTITY_ROLES).length, 6);
});
