import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/grade-ops-rules.ts";
const now = new Date("2026-10-27T10:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86_400_000);

test("GRD014: override roles, caps and decisions", () => {
  const ok = {
    role: "REGISTRAR",
    oldScore: 40,
    newScore: 45,
    totalMarks: 100,
    reason: "Marking error found on question 4",
    resultsApproved: false,
  };
  assert.equal(R.overrideProblem(ok), null);
  assert.match(R.overrideProblem({ ...ok, role: "TRAINER" })!, /cannot override/);
  assert.match(R.overrideProblem({ ...ok, newScore: 120 })!, /more than 100/);
  assert.match(R.overrideProblem({ ...ok, newScore: -1 })!, /negative/);
  assert.match(R.overrideProblem({ ...ok, reason: "typo" })!, /Explain/);
  assert.match(R.overrideProblem({ ...ok, newScore: 40 })!, /same as/);
  assert.match(R.overrideProblem({ ...ok, resultsApproved: true })!, /Reopen/);
  assert.equal(R.overrideNeedsApproval("REGISTRAR", 40, 45, 100), false);
  assert.equal(R.overrideNeedsApproval("REGISTRAR", 40, 60, 100), true);
  assert.equal(R.overrideNeedsApproval("PRINCIPAL", 0, 100, 100), false);
  assert.match(
    R.overrideDecisionProblem(
      { status: "pending", requestedById: "a" },
      "a",
      "PRINCIPAL",
      true,
      null,
    )!,
    /different person/,
  );
  assert.match(
    R.overrideDecisionProblem(
      { status: "pending", requestedById: "a" },
      "b",
      "REGISTRAR",
      true,
      null,
    )!,
    /cannot decide/,
  );
  assert.equal(
    R.overrideDecisionProblem(
      { status: "pending", requestedById: "a" },
      "b",
      "PRINCIPAL",
      true,
      null,
    ),
    null,
  );
});
test("GRD024: CSV parsing and row validation", () => {
  assert.match(R.parseGradeCsv("").problem!, /empty/);
  assert.match(R.parseGradeCsv("name,mark\nx,1").problem!, /student number/);
  const p = R.parseGradeCsv(
    'Student Number,Score,Feedback\nS1,45,"Good, clear"\nS2,abc,\nS3,150,\nS1,50,\nS9,10,\n,5,',
  );
  assert.equal(p.problem, null);
  assert.equal(p.rows.length, 6);
  assert.equal(p.rows[0].feedback, "Good, clear");
  const v = R.validateImportRows(p.rows, {
    totalMarks: 100,
    enrolled: new Set(["S1", "S2", "S3"]),
    alreadyGraded: new Set(),
    resultsApproved: false,
  });
  assert.deepEqual(
    v.ok.map((r) => r.studentNumber),
    ["S1"],
  );
  assert.deepEqual(
    v.errors.map((e) => e.line),
    [3, 4, 5, 6, 7],
  );
  assert.match(v.errors[0].message, /not a number/);
  assert.match(v.errors[1].message, /outside 0 to 100/);
  assert.match(v.errors[2].message, /more than once/);
  assert.match(v.errors[3].message, /not enrolled/);
  assert.equal(
    R.validateImportRows(p.rows, {
      totalMarks: 100,
      enrolled: new Set(["S1"]),
      alreadyGraded: new Set(),
      resultsApproved: true,
    }).ok.length,
    0,
  );
  assert.match(
    R.importCommitProblem({ status: "committed", errorCount: 0, okCount: 3 }, false)!,
    /already/,
  );
  assert.match(
    R.importCommitProblem({ status: "preview", errorCount: 1, okCount: 3 }, false)!,
    /errors/,
  );
  assert.equal(R.importCommitProblem({ status: "preview", errorCount: 1, okCount: 3 }, true), null);
  assert.match(
    R.importCommitProblem({ status: "preview", errorCount: 2, okCount: 0 }, true)!,
    /No valid/,
  );
});
test("GRD025: reconciliation finds each kind of problem", () => {
  const a = { totalMarks: 100, resultsPublished: true, resultsApprovedAt: day(-1), maxAttempts: 1 };
  const subs = [
    { id: "1", studentUserId: "u1", score: 120, gradedAt: day(-2), gradedById: "t" },
    { id: "2", studentUserId: "u2", score: 50, gradedAt: day(-2), gradedById: null },
    { id: "3", studentUserId: "u3", score: 60, gradedAt: now, gradedById: "t" },
    { id: "4", studentUserId: "u4", score: null, gradedAt: null, gradedById: null },
    { id: "5", studentUserId: "u1", score: 10, gradedAt: day(-2), gradedById: "t" },
  ];
  const out = R.reconcileGrades(subs, a)
    .map((x) => x.issue)
    .join(" | ");
  for (const re of [
    /outside 0 to 100/,
    /nobody is recorded/,
    /changed after results were approved/,
    /no mark/,
    /2 submissions but only 1/,
  ])
    assert.match(out, re);
  assert.match(R.reconcileGrades([], { ...a, resultsApprovedAt: null })[0].issue, /never approved/);
  assert.equal(
    R.reconcileGrades(
      [{ id: "1", studentUserId: "u", score: 50, gradedAt: day(-1), gradedById: "t" }],
      { ...a, resultsPublished: false, resultsApprovedAt: null },
    ).length,
    0,
  );
});
test("GRD033: borderline range and decisions", () => {
  assert.equal(R.isBorderline(49, 100, 50), true);
  assert.equal(R.isBorderline(47, 100, 50), false);
  assert.equal(R.isBorderline(50, 100, 50), false);
  assert.equal(R.isBorderline(null, 100, 50), false);
  const d = (o: object) =>
    R.borderlineDecisionProblem(
      { decision: "raise", newScore: 50, note: "Consistent borderline work", ...o },
      49,
      100,
      50,
      false,
    );
  assert.equal(d({}), null);
  assert.match(d({ decision: "maybe" })!, /keep or raise/);
  assert.match(d({ note: "x" })!, /reason/);
  assert.match(d({ newScore: 49 })!, /higher/);
  assert.match(d({ newScore: 55 })!, /up to the pass mark/);
  assert.match(
    R.borderlineDecisionProblem(
      { decision: "raise", newScore: 50, note: "Consistent borderline work" },
      49,
      100,
      50,
      true,
    )!,
    /Reopen/,
  );
  assert.equal(
    R.borderlineDecisionProblem(
      { decision: "keep", note: "Work does not merit raise" },
      49,
      100,
      50,
      true,
    ),
    null,
  );
});
test("GRD034/035: missing work and special consideration", () => {
  assert.match(R.missingProblem("vanish", "reason!")!, /how the missing/);
  assert.equal(R.missingProblem("excused", "Medical"), null);
  assert.deepEqual(R.missingStudents(["a", "b", "c"], ["b"]), ["a", "c"]);
  assert.match(
    R.considerationProblem({ kind: "x", evidenceNote: "long enough note" }, null, now)!,
    /circumstance/,
  );
  assert.match(
    R.considerationProblem({ kind: "illness", evidenceNote: "short" }, null, now)!,
    /Describe/,
  );
  assert.match(
    R.considerationProblem(
      { kind: "illness", evidenceNote: "Hospital letter attached" },
      day(-20),
      now,
    )!,
    /within 14 days/,
  );
  assert.equal(
    R.considerationProblem(
      { kind: "illness", evidenceNote: "Hospital letter attached" },
      day(-3),
      now,
    ),
    null,
  );
  const r = { status: "pending", studentUserId: "s" };
  assert.match(R.considerationDecisionProblem(r, "s", true, "resit", null)!, /your own/);
  assert.match(R.considerationDecisionProblem(r, "o", true, "magic", null)!, /Choose the outcome/);
  assert.match(R.considerationDecisionProblem(r, "o", false, null, "")!, /why/);
  assert.equal(R.considerationDecisionProblem(r, "o", true, "resit", null), null);
  assert.deepEqual(["resit", "exclude", "extension"].map(R.outcomeTreatment), [
    "deferred",
    "excused",
    "incomplete",
  ]);
});
test("GRD036: misconduct link effects", () => {
  assert.match(R.linkProblem("burn")!, /effect/);
  assert.match(R.linkProblem("cap", null)!, /cap/);
  assert.equal(R.linkProblem("cap", 40), null);
  assert.equal(R.linkHoldsResult({ status: "active", effect: "hold" }), true);
  assert.equal(R.linkHoldsResult({ status: "cleared", effect: "hold" }), false);
  assert.equal(R.linkedScore(80, 100, { status: "active", effect: "zero", capPercent: null }), 0);
  assert.equal(R.linkedScore(80, 100, { status: "active", effect: "cap", capPercent: 40 }), 40);
  assert.equal(R.linkedScore(30, 100, { status: "active", effect: "cap", capPercent: 40 }), 30);
  assert.equal(R.linkedScore(80, 100, { status: "cleared", effect: "zero", capPercent: null }), 80);
  assert.equal(
    R.linkedScore(null, 100, { status: "active", effect: "zero", capPercent: null }),
    null,
  );
});
test("GRD037: reassessment final mark", () => {
  assert.deepEqual(
    R.reassessmentScore({
      originalScore: 30,
      attemptScore: 80,
      total: 100,
      passPct: 50,
      capAtPass: true,
    }),
    { finalScore: 50, capped: true },
  );
  assert.deepEqual(
    R.reassessmentScore({
      originalScore: 30,
      attemptScore: 80,
      total: 100,
      passPct: 50,
      capAtPass: false,
    }),
    { finalScore: 80, capped: false },
  );
  assert.deepEqual(
    R.reassessmentScore({
      originalScore: 45,
      attemptScore: 20,
      total: 100,
      passPct: 50,
      capAtPass: true,
    }),
    { finalScore: 45, capped: false },
  );
  assert.match(
    R.reassessmentProblem(
      { attemptScore: 120, total: 100, originalScore: 30, passPct: 50 },
      false,
    )!,
    /between 0 and 100/,
  );
  assert.match(
    R.reassessmentProblem({ attemptScore: 60, total: 100, originalScore: 55, passPct: 50 }, false)!,
    /already passed/,
  );
  assert.match(
    R.reassessmentProblem({ attemptScore: 60, total: 100, originalScore: 30, passPct: 50 }, true)!,
    /Reopen/,
  );
  assert.equal(
    R.reassessmentProblem({ attemptScore: 60, total: 100, originalScore: 30, passPct: 50 }, false),
    null,
  );
});
test("Gradebook adjustments combine treatment, reassessment and link", () => {
  const base = { score: null, submitted: false, total: 100 };
  assert.deepEqual(R.adjustCell(base, undefined), { skip: false, score: null, submitted: false });
  assert.deepEqual(R.adjustCell(base, { treatment: "zero" }), {
    skip: false,
    score: 0,
    submitted: true,
  });
  assert.equal(R.adjustCell(base, { treatment: "excused" }).skip, true);
  assert.equal(R.adjustCell(base, { treatment: "deferred" }).skip, true);
  assert.equal(
    R.adjustCell({ score: 30, submitted: true, total: 100 }, { treatment: "excused" }).skip,
    false,
  );
  assert.equal(
    R.adjustCell({ score: 30, submitted: true, total: 100 }, { reassessmentFinal: 50 }).score,
    50,
  );
  assert.equal(
    R.adjustCell(
      { score: 30, submitted: true, total: 100 },
      { reassessmentFinal: 50, link: { status: "active", effect: "cap", capPercent: 40 } },
    ).score,
    40,
  );
});
test("GRD039/040: locks and reopening", () => {
  assert.deepEqual(
    R.lockViolations(
      [
        { id: "a", gradedAt: day(1) },
        { id: "b", gradedAt: day(-1) },
        { id: "c", gradedAt: null },
      ],
      now,
    ),
    ["a"],
  );
  assert.deepEqual(R.lockViolations([{ id: "a", gradedAt: day(1) }], null), []);
  assert.match(R.lockProblem("x", true)!, /already locked/);
  assert.match(R.lockProblem("", false)!, /why/);
  assert.equal(R.lockProblem("Moderation in progress", false), null);
  assert.match(R.lockMessage("Moderation"), /Grades are locked: Moderation/);
  assert.match(
    R.reopenRequestProblem({
      reason: "Late-found marking error on paper 2",
      resultsApprovedAt: null,
      pending: false,
    })!,
    /nothing to reopen/,
  );
  assert.match(
    R.reopenRequestProblem({
      reason: "Late-found marking error on paper 2",
      resultsApprovedAt: now,
      pending: true,
    })!,
    /already waiting/,
  );
  assert.match(
    R.reopenRequestProblem({ reason: "short", resultsApprovedAt: now, pending: false })!,
    /Explain/,
  );
  assert.equal(
    R.reopenRequestProblem({
      reason: "Late-found marking error on paper 2",
      resultsApprovedAt: now,
      pending: false,
    }),
    null,
  );
  const r = { status: "pending", requestedById: "a" };
  assert.match(R.reopenDecisionProblem(r, "a", "PRINCIPAL", true, null)!, /different person/);
  assert.match(R.reopenDecisionProblem(r, "b", "TRAINER", true, null)!, /cannot decide/);
  assert.equal(R.reopenDecisionProblem(r, "b", "PRINCIPAL", true, null), null);
  assert.equal(R.reopenOverdue({ status: "approved", reopenedAt: day(-8) }, now), true);
  assert.equal(R.reopenOverdue({ status: "approved", reopenedAt: day(-2) }, now), false);
});
