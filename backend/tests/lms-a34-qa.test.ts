import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a34-qa-rules.ts";

const now = new Date("2026-11-10T09:00:00Z");
const d = (days: number) => new Date(now.getTime() + days * 86_400_000);
test("QA020: reviewer assignment rules", () => {
  const ok = {
    kind: "moderation",
    subjectType: "marking_guide",
    reviewerId: "r",
    ownerId: "o",
    reviewerRole: "QA_OFFICER",
    openForSubject: 0,
    openForReviewer: 0,
    alreadyAssigned: false,
  };
  assert.equal(R.assignProblem(ok), null);
  assert.match(R.assignProblem({ ...ok, reviewerId: "o" })!, /own work/);
  assert.match(R.assignProblem({ ...ok, reviewerRole: "STUDENT" })!, /can't do this kind/);
  assert.match(R.assignProblem({ ...ok, subjectType: "policy" })!, /applies to/);
  assert.match(R.assignProblem({ ...ok, alreadyAssigned: true })!, /already has/);
  assert.match(R.assignProblem({ ...ok, openForSubject: 3 })!, /At most 3/);
  assert.match(R.assignProblem({ ...ok, openForReviewer: 10 })!, /10 open/);
  assert.match(R.assignProblem({ ...ok, kind: "nope" })!, /Unknown/);
  assert.match(
    R.assignProblem({
      ...ok,
      kind: "integrity_policy",
      subjectType: "policy",
      reviewerRole: "TRAINER",
    })!,
    /can't do this kind/,
  );
});
test("QA021: due dates, reminders and escalation", () => {
  assert.equal(R.dueProblem(null, now), null);
  assert.match(R.dueProblem(d(-1), now)!, /past/);
  assert.match(R.dueProblem(d(120), now)!, /90 days/);
  assert.match(R.dueProblem(new Date("x"), now)!, /not valid/);
  assert.equal(R.defaultDue("moderation", now).getTime(), d(7).getTime());
  assert.equal(R.defaultDue("integrity_policy", now).getTime(), d(14).getTime());
  const r = (due: number | null, extra: object = {}) => ({
    status: "assigned",
    dueAt: due === null ? null : d(due),
    remindedAt: null,
    escalatedAt: null,
    ...extra,
  });
  assert.equal(R.reminderDue(r(5), now), false);
  assert.equal(R.reminderDue(r(0.5), now), true);
  assert.equal(R.reminderDue(r(-2), now), true);
  assert.equal(
    R.reminderDue(r(-2, { remindedAt: new Date(now.getTime() - 3_600_000) }), now),
    false,
    "not twice in 24 h",
  );
  assert.equal(R.reminderDue(r(-2, { status: "approved" }), now), false);
  assert.equal(R.reminderDue(r(null), now), false);
  assert.equal(R.escalationDue(r(-2), now), false);
  assert.equal(R.escalationDue(r(-3), now), true);
  assert.equal(R.escalationDue(r(-5, { escalatedAt: now }), now), false);
  const sum = R.deadlineSummary(
    [
      { ...r(-4), reviewerId: "a" },
      { ...r(-1), reviewerId: "a" },
      { ...r(2), reviewerId: "b" },
      { ...r(null), reviewerId: "b" },
      { ...r(-9, { status: "approved" }), reviewerId: "c" },
    ],
    now,
  );
  assert.deepEqual(
    [sum.open, sum.overdue, sum.dueSoon, sum.noDueDate, sum.worstOverdueDays],
    [4, 2, 1, 1, 4],
  );
  assert.deepEqual(sum.overdueByReviewer, [{ reviewerId: "a", count: 2 }]);
});
test("QA008/009: automatic guide and rubric checks", () => {
  const g = R.guideChecks(
    [
      { text: "Defines X", guidance: "2 marks for the definition", marks: 5 },
      { text: "Example", marks: 5 },
    ],
    10,
  );
  assert.deepEqual(g.errors, []);
  assert.equal(g.warnings.length, 1);
  assert.match(R.guideChecks([{ text: "A", marks: 4 }], 10).errors[0], /adds up to 4/);
  assert.match(R.guideChecks([], 10).errors[0], /empty/);
  assert.match(R.guideChecks([{ text: " ", marks: 10 }], 10).errors[0], /no description/);
  const ok = R.rubricProblems(
    [
      { name: "Content", description: "Accuracy of the answer", maxMarks: 6 },
      { name: "Style", description: "Clarity of writing", maxMarks: 4 },
    ],
    10,
  );
  assert.deepEqual(ok, { errors: [], warnings: [] });
  const bad = R.rubricProblems(
    [
      { name: "A", maxMarks: 7 },
      { name: "a", description: "long enough text", maxMarks: 0 },
    ],
    10,
  );
  assert.ok(
    bad.errors.some((e) => /twice/.test(e)) &&
      bad.errors.some((e) => /above zero/.test(e)) &&
      bad.errors.some((e) => /add up/.test(e)),
  );
  assert.ok(
    R.rubricProblems(
      [{ name: "Only", description: "the only criterion here", maxMarks: 10 }],
      10,
    ).warnings.some((w) => /single criterion/.test(w)),
  );
  assert.ok(
    R.rubricProblems(
      [
        { name: "Big", description: "carries nearly all", maxMarks: 8 },
        { name: "Small", description: "a little bit more", maxMarks: 2 },
      ],
      10,
    ).warnings.some((w) => /60%/.test(w)),
  );
  assert.match(R.rubricProblems(null).errors[0], /no criteria/);
  assert.equal(R.isStale(3, 3), false);
  assert.equal(R.isStale(3, 4), true);
  assert.equal(R.isStale(null, 4), false);
});
test("QA008/012/013/014: checklist outcome needs every item and a reason for a fail", () => {
  const all = Object.fromEntries(R.KINDS.moderation.checklist.map((c) => [c, true]));
  assert.deepEqual(R.reviewOutcome("moderation", all, null), {
    outcome: "approved",
    problem: null,
    failed: [],
  });
  assert.match(
    R.reviewOutcome("moderation", { ...all, marks_sum_to_total: undefined as never }, null)
      .problem!,
    /missing: marks_sum_to_total/,
  );
  const failing = { ...all, model_answers_clear: false };
  assert.match(R.reviewOutcome("moderation", failing, "no")!.problem!, /Explain/);
  const o = R.reviewOutcome("moderation", failing, "Model answers are ambiguous in item 2.");
  assert.deepEqual(
    [o.outcome, o.problem, o.failed],
    ["changes_requested", null, ["model_answers_clear"]],
  );
  const acc = Object.fromEntries(R.KINDS.accessibility.checklist.map((c) => [c, true]));
  const major = [
    { item: "Image has no alt text", severity: "major" as const, status: "open" as const },
  ];
  assert.equal(
    R.reviewOutcome("accessibility", acc, "Add alt text to the figure.", major).outcome,
    "changes_requested",
  );
  assert.match(R.reviewOutcome("accessibility", acc, null, major).problem!, /Explain/);
  assert.equal(
    R.reviewOutcome("accessibility", acc, null, [{ item: "x", severity: "minor", status: "open" }])
      .outcome,
    "approved",
  );
  assert.equal(R.canCloseAccessibility(major).ok, false);
  assert.equal(R.canCloseAccessibility([{ ...major[0], status: "fixed" }]).ok, true);
  assert.equal(R.canCloseAccessibility(null).ok, true);
  assert.match(R.findingsProblem([{ item: "", severity: "major" }])!, /item name/);
  assert.match(R.findingsProblem([{ item: "x", severity: "huge" }])!, /severity/);
  assert.match(R.findingsProblem("x")!, /list/);
  assert.equal(R.findingsProblem(null), null);
});
test("QA014: the integrity-policy review cycle", () => {
  const base = { version: 2, lastReviewedVersion: 2, lastReviewedAt: d(-100), now };
  assert.equal(R.policyReviewStatus({ ...base, lastReviewedAt: null }).status, "never_reviewed");
  assert.equal(R.policyReviewStatus({ ...base, lastReviewedVersion: 1 }).status, "version_changed");
  assert.equal(
    R.policyReviewStatus({ ...base, lastOutcome: "changes_requested" }).status,
    "changes_pending",
  );
  assert.equal(R.policyReviewStatus(base).status, "current");
  assert.equal(R.policyReviewStatus({ ...base, lastReviewedAt: d(-330) }).status, "due_soon");
  assert.equal(R.policyReviewStatus({ ...base, lastReviewedAt: d(-400) }).status, "overdue");
});
test("QA022: comments validate, nest and resolve under rules", () => {
  assert.match(R.commentProblem(" ")!, /Write/);
  assert.match(R.commentProblem("x".repeat(4001))!, /4000/);
  assert.equal(R.commentProblem("Please clarify item 2"), null);
  const c = (
    id: string,
    parentId: string | null,
    mins: number,
    resolvedAt: Date | null = null,
  ) => ({
    id,
    parentId,
    authorId: "a",
    body: id,
    resolvedAt,
    createdAt: new Date(now.getTime() + mins * 60000),
  });
  const t = R.buildThreads([
    c("r1", "t1", 5),
    c("t1", null, 0),
    c("t2", null, 10, now),
    c("r2", "t1", 7),
  ]);
  assert.equal(t.total, 4);
  assert.equal(t.open, 1);
  assert.deepEqual(
    t.threads.map((x) => x.id),
    ["t1", "t2"],
  );
  assert.deepEqual(
    (t.threads[0].replies as { id: string }[]).map((x) => x.id),
    ["r1", "r2"],
  );
  const th = { authorId: "a", parentId: null, resolvedAt: null };
  assert.equal(R.resolveProblem(th, "a", "o", "TRAINER"), null);
  assert.equal(R.resolveProblem(th, "o", "o", "TRAINER"), null);
  assert.equal(R.resolveProblem(th, "x", "o", "QA_OFFICER"), null);
  assert.match(R.resolveProblem(th, "x", "o", "TRAINER")!, /Only the author/);
  assert.match(R.resolveProblem({ ...th, parentId: "p" }, "a", "o", "X")!, /first comment/);
  assert.match(R.resolveProblem({ ...th, resolvedAt: now }, "a", "o", "X")!, /already/);
});
test("QA007: question issues and the bank quality summary", () => {
  const good = {
    id: "g",
    approved: true,
    fairness: "pass",
    accessibility: "pass",
    openReports: 0,
    pendingReviews: 0,
    answered: 40,
    pCorrect: 0.6,
    discrimination: 0.4,
    uses: 2,
  };
  assert.deepEqual(R.questionIssues(good), []);
  assert.deepEqual(
    R.questionIssues({
      ...good,
      approved: false,
      fairness: "concerns",
      accessibility: null,
      openReports: 2,
      pendingReviews: 1,
      pCorrect: 0.99,
      discrimination: 0.02,
    }).sort(),
    [
      "fairness_concerns",
      "no_accessibility_review",
      "not_approved",
      "open_learner_reports",
      "poor_discrimination",
      "review_pending",
      "too_easy",
    ],
  );
  assert.deepEqual(
    R.questionIssues({ ...good, answered: 5, pCorrect: 0.99, discrimination: 0 }),
    [],
    "too few answers to judge",
  );
  assert.ok(R.questionIssues({ ...good, pCorrect: 0.05 }).includes("too_hard"));
  const s = R.bankQuality([
    good,
    { ...good, id: "b", fairness: "concerns", openReports: 1, uses: 0 },
    { ...good, id: "c", accessibility: null },
  ]);
  assert.deepEqual(
    [
      s.questions,
      s.healthy,
      s.healthyPercent,
      s.noBlockingIssue,
      s.reviewedBoth,
      s.counts.neverUsed,
    ],
    [3, 1, 33.3, 2, 2, 1],
  );
  assert.equal(s.worst[0].id, "b");
  assert.equal(R.bankQuality([]).healthyPercent, null);
});
test("QA027/028/029: change requests are validated per subject", () => {
  const req = (
    subjectType: string,
    proposal: Record<string, unknown>,
    summary = "The accreditor asked for this change.",
  ) =>
    R.changeRequestProblem({
      subjectType,
      fields: Object.keys(proposal),
      title: "T",
      summary,
      proposal,
    });
  assert.equal(req("curriculum", { semester: 3, creditHours: 4 }), null);
  assert.equal(req("assessment", { totalMarks: 50, passMarkPercent: 40 }), null);
  assert.equal(req("course", { capacity: 30, description: "New text" }), null);
  assert.match(req("curriculum", { semester: 3 }, "short")!, /at least 20/);
  assert.match(req("curriculum", { id: "x" })!, /can't be changed/);
  assert.match(req("curriculum", { semester: 13 })!, /1 to 12/);
  assert.match(req("assessment", { totalMarks: 0 })!, /above zero/);
  assert.match(req("assessment", { passMarkPercent: 120 })!, /percentage/);
  assert.match(req("course", { capacity: 0 })!, /above zero/);
  assert.match(req("bogus", { a: 1 })!, /Unknown/);
  assert.match(
    R.changeRequestProblem({
      subjectType: "course",
      fields: ["capacity"],
      title: "T",
      summary: "x".repeat(30),
      proposal: {},
    })!,
    /no new value/,
  );
  assert.match(
    R.changeRequestProblem({
      subjectType: "course",
      fields: ["capacity"],
      title: "T",
      summary: "x".repeat(30),
      proposal: { capacity: 5, language: "en" },
    })!,
    /not listed/,
  );
  assert.match(
    R.changeRequestProblem({
      subjectType: "course",
      fields: [],
      title: "T",
      summary: "x".repeat(30),
      proposal: {},
    })!,
    /List the fields/,
  );
});
test("QA027/028/029: steps and the two-person rule", () => {
  assert.deepEqual(R.stepsFrom(undefined, "assessment"), ["QA_OFFICER", "PRINCIPAL"]);
  assert.deepEqual(R.stepsFrom(["QA_OFFICER", "bad role"], "course"), ["QA_OFFICER", "PRINCIPAL"]);
  assert.deepEqual(R.stepsFrom(["A", "B", "C", "D", "E"], "course"), ["A", "B", "C", "PRINCIPAL"]);
  const base = {
    steps: ["QA_OFFICER", "PRINCIPAL"],
    currentStep: 1,
    status: "pending",
    requestedById: "req",
    deciderId: "qa1",
    deciderRole: "QA_OFFICER",
    priorDeciders: [] as string[],
    outcome: "approved",
    note: null,
  };
  assert.equal(R.stepDecisionProblem(base), null);
  assert.match(R.stepDecisionProblem({ ...base, deciderId: "req" })!, /own change/);
  assert.match(R.stepDecisionProblem({ ...base, deciderRole: "TRAINER" })!, /needs a qa officer/);
  assert.equal(R.stepDecisionProblem({ ...base, deciderRole: "SUPER_ADMIN" }), null);
  assert.match(
    R.stepDecisionProblem({
      ...base,
      currentStep: 2,
      deciderRole: "PRINCIPAL",
      deciderId: "qa1",
      priorDeciders: ["qa1"],
    })!,
    /different person/,
  );
  assert.match(R.stepDecisionProblem({ ...base, outcome: "rejected", note: "no" })!, /why/);
  assert.equal(
    R.stepDecisionProblem({
      ...base,
      outcome: "rejected",
      note: "Conflicts with the accreditation scheme.",
    }),
    null,
  );
  assert.match(R.stepDecisionProblem({ ...base, status: "approved" })!, /no longer/);
  assert.match(R.stepDecisionProblem({ ...base, outcome: "maybe" })!, /approved or rejected/);
  assert.deepEqual(R.afterDecision(["A", "B"], 1, "approved"), {
    status: "pending",
    currentStep: 2,
  });
  assert.deepEqual(R.afterDecision(["A", "B"], 2, "approved"), {
    status: "approved",
    currentStep: 2,
  });
  assert.deepEqual(R.afterDecision(["A", "B"], 1, "rejected"), {
    status: "rejected",
    currentStep: 1,
  });
});
test("QA027/028/029: an approval authorises one specific change, once, for a limited time", () => {
  const a = {
    subjectType: "assessment",
    subjectId: "a1",
    status: "approved",
    appliedAt: null,
    decidedAt: d(-2),
    proposal: { totalMarks: 50, durationMinutes: 90 },
  };
  const want = { subjectType: "assessment", subjectId: "a1", fields: ["totalMarks"] };
  assert.equal(R.approvalCovers(a, want, now), null);
  assert.match(R.approvalCovers(a, { ...want, subjectId: "a2" }, now)!, /different item/);
  assert.match(R.approvalCovers({ ...a, status: "pending" }, want, now)!, /not been approved/);
  assert.match(R.approvalCovers({ ...a, appliedAt: now }, want, now)!, /already been used/);
  assert.match(R.approvalCovers({ ...a, decidedAt: d(-40) }, want, now)!, /expired/);
  assert.match(
    R.approvalCovers(a, { ...want, fields: ["totalMarks", "maxAttempts"] }, now)!,
    /does not cover: maxAttempts/,
  );
  assert.deepEqual(
    R.changedFields(
      { totalMarks: 100, title: "A", opensAt: new Date("2026-01-01"), tags: [1, 2] },
      {
        totalMarks: 100,
        title: "B",
        opensAt: new Date("2026-01-01T00:00:00Z"),
        tags: [1, 2],
        extra: undefined,
      },
    ),
    ["title"],
  );
  assert.deepEqual(R.changedFields({ closesAt: null }, { closesAt: new Date("2026-02-02") }), [
    "closesAt",
  ]);
});
