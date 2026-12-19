// A16 — support tickets (SUP) and competency-based assessment (CBA). Pure-library tests; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  categoryOf,
  pickAssignee,
  responseSla,
  responseTimeReport,
  staffTicketFilter,
  statusChangeProblem,
  targetHours,
  messageProblem,
  CATEGORY_OWNER_ROLE,
} from "../src/lib/support-rules.js";
import {
  MAX_ATTEMPTS,
  buildPortfolio,
  candidateAttemptView,
  competencyHistory,
  criteriaChangeProblem,
  criteriaProblem,
  nextAttemptNo,
  scoreProblem,
  submissionScoreFor,
} from "../src/lib/cba-rules.js";

const H = 3_600_000;
const t0 = new Date("2026-10-01T08:00:00Z");
const at = (h: number) => new Date(t0.getTime() + h * H);

// ---- support ----

test("a ticket cannot be resolved without saying how, and only legal moves are allowed", () => {
  assert.equal(statusChangeProblem("open", "in_progress"), null);
  assert.match(
    statusChangeProblem("open", "resolved", "  ")!.message,
    /how the ticket was resolved/,
  );
  assert.equal(statusChangeProblem("open", "resolved", "Reset the account")!, null);
  assert.equal(statusChangeProblem("resolved", "open"), null);
  assert.equal(statusChangeProblem("resolved", "in_progress")!.status, 409);
  assert.equal(statusChangeProblem("open", "banana")!.status, 400);
  assert.equal(statusChangeProblem("escalated", "open")!.status, 409);
});

test("assignment goes to the least-loaded member, ties broken by id", () => {
  assert.equal(pickAssignee([]), null);
  assert.equal(
    pickAssignee([
      { id: "b", open: 2 },
      { id: "a", open: 5 },
      { id: "c", open: 2 },
    ]),
    "b",
  );
  assert.equal(
    pickAssignee([
      { id: "z", open: 0 },
      { id: "y", open: 0 },
    ]),
    "y",
  );
  assert.equal(CATEGORY_OWNER_ROLE.technical, "ICT_ADMIN");
});

test("response targets: met, missed, due and overdue", () => {
  const base = { createdAt: t0, resolvedAt: null, status: "open", priority: "normal" };
  assert.equal(targetHours("urgent"), 4);
  assert.equal(targetHours("weird"), 24);
  assert.equal(responseSla({ ...base, firstResponseAt: at(5) }).state, "met");
  assert.equal(responseSla({ ...base, firstResponseAt: at(30) }).state, "missed");
  assert.equal(responseSla({ ...base, firstResponseAt: null }, at(10)).state, "due");
  assert.equal(responseSla({ ...base, firstResponseAt: null }, at(25)).state, "overdue");
  assert.equal(
    responseSla({ ...base, priority: "urgent", firstResponseAt: at(5) }).state,
    "missed",
  );
  // closed without a reply counts as answered at closing
  assert.equal(
    responseSla({ ...base, status: "resolved", resolvedAt: at(2), firstResponseAt: null }).state,
    "met",
  );
});

test("response-time report averages, medians and groups by priority and category", () => {
  const rows = [
    {
      createdAt: t0,
      firstResponseAt: at(2),
      resolvedAt: null,
      status: "in_progress",
      priority: "normal",
      category: "technical",
    },
    {
      createdAt: t0,
      firstResponseAt: at(30),
      resolvedAt: null,
      status: "in_progress",
      priority: "normal",
      category: "technical",
    },
    {
      createdAt: t0,
      firstResponseAt: null,
      resolvedAt: null,
      status: "open",
      priority: "high",
      category: "other",
    },
  ];
  const r = responseTimeReport(rows, at(100));
  assert.equal(r.overall.tickets, 3);
  assert.equal(r.overall.answered, 2);
  assert.equal(r.overall.avgFirstResponseHours, 16);
  assert.equal(r.overall.medianFirstResponseHours, 16);
  assert.equal(r.overall.withinTargetPercent, 50);
  assert.equal(r.overall.overdueNow, 1);
  assert.equal(r.byPriority.high.overdueNow, 1);
  assert.equal(r.byCategory.technical.tickets, 2);
  assert.equal(responseTimeReport([]).overall.avgFirstResponseHours, null);
});

test("category comes from the column, falling back to the old subject prefix", () => {
  assert.equal(categoryOf({ category: "technical", subject: "x" }), "technical");
  assert.equal(
    categoryOf({ category: "other", subject: "[Academic appeal] Missing mark" }),
    "academic_appeal",
  );
  assert.equal(categoryOf({ category: null, subject: "plain" }), "other");
});

test("staff see what their role allows", () => {
  assert.equal(staffTicketFilter("COUNSELLOR", "u1"), null);
  assert.deepEqual(staffTicketFilter("QA_OFFICER", "u9"), { assignedToId: "u9" });
  assert.deepEqual(staffTicketFilter("ICT_ADMIN", "u2"), {
    OR: [{ assignedToId: "u2" }, { category: "technical" }],
  });
  assert.ok(messageProblem("  "));
  assert.equal(messageProblem("hello"), null);
  assert.ok(messageProblem("x".repeat(5001)));
});

// ---- competency-based assessment ----

const crit = [
  { name: "Wears PPE", mandatory: true },
  { name: "Cleans station", mandatory: false },
];

test("a checklist needs distinct criteria and at least one mandatory one", () => {
  assert.equal(criteriaProblem(crit), null);
  assert.match(criteriaProblem([])!, /at least one/);
  assert.match(
    criteriaProblem([
      { name: "A", mandatory: true },
      { name: " a ", mandatory: false },
    ])!,
    /twice/,
  );
  assert.match(criteriaProblem([{ name: "A", mandatory: false }])!, /mandatory/);
  assert.match(
    criteriaProblem(Array.from({ length: 51 }, (_, i) => ({ name: `c${i}`, mandatory: true })))!,
    /at most/,
  );
});

test("criteria are fixed once a candidate has been assessed", () => {
  assert.equal(criteriaChangeProblem(0, crit, [{ name: "New", mandatory: true }]), null);
  assert.equal(criteriaChangeProblem(2, crit, [...crit].reverse()), null); // reordering alone is fine
  assert.match(
    criteriaChangeProblem(2, crit, [{ name: "Wears PPE", mandatory: false }, crit[1]])!,
    /can no longer change/,
  );
});

const calls = (a: boolean, b: boolean, extra: object = {}) => [
  { name: "Wears PPE", competent: a, comment: a ? undefined : "No gloves", ...extra },
  { name: "Cleans station", competent: b, comment: b ? undefined : "Left oil" },
];
const ok = { override: false, ownedEvidence: new Set(["f1", "f2"]) };

test("scoring: outcome follows mandatory criteria; not yet competent needs comments and feedback", () => {
  assert.equal(scoreProblem(crit, calls(true, false), undefined, 0, ok).outcome, "competent");
  assert.equal(
    scoreProblem(crit, calls(false, true), "Redo the safety check", 0, ok).outcome,
    "not_yet_competent",
  );
  assert.match(scoreProblem(crit, calls(false, true), "", 0, ok).problem!.message, /feedback/);
  assert.match(
    scoreProblem(
      crit,
      [
        { name: "Wears PPE", competent: false },
        { name: "Cleans station", competent: true },
      ],
      "Redo",
      0,
      ok,
    ).problem!.message,
    /what was missing/,
  );
  assert.equal(scoreProblem(crit, [calls(true, true)[0]], undefined, 0, ok).problem!.status, 400); // missing a criterion
});

test("scoring: evidence must be the candidate's own and capped per criterion", () => {
  assert.equal(
    scoreProblem(crit, calls(true, true, { evidenceAssetIds: ["f1"] }), undefined, 0, ok).problem,
    null,
  );
  assert.match(
    scoreProblem(crit, calls(true, true, { evidenceAssetIds: ["zzz"] }), undefined, 0, ok).problem!
      .message,
    /not one of this candidate/,
  );
  assert.match(
    scoreProblem(
      crit,
      calls(true, true, { evidenceAssetIds: ["f1", "f1", "f1", "f1", "f1", "f2"] }),
      undefined,
      0,
      ok,
    ).problem!.message,
    /At most/,
  );
});

test("reassessment is limited unless an officer overrides", () => {
  assert.equal(
    scoreProblem(crit, calls(true, true), undefined, MAX_ATTEMPTS - 1, ok).problem,
    null,
  );
  assert.equal(
    scoreProblem(crit, calls(true, true), undefined, MAX_ATTEMPTS, ok).problem!.status,
    409,
  );
  assert.equal(
    scoreProblem(crit, calls(true, true), undefined, MAX_ATTEMPTS, { ...ok, override: true })
      .problem,
    null,
  );
  assert.equal(nextAttemptNo([]), 1);
  assert.equal(nextAttemptNo([1, 2]), 3);
  assert.equal(submissionScoreFor("competent", 40), 40);
  assert.equal(submissionScoreFor("not_yet_competent", 40), 0);
});

test("candidate view shows each attempt and what is still to demonstrate", () => {
  const v = candidateAttemptView([
    {
      attemptNo: 2,
      overallOutcome: "competent",
      feedback: "Well done",
      assessedAt: at(48),
      criteriaCalls: [{ name: "A", competent: true }],
    },
    {
      attemptNo: 1,
      overallOutcome: "not_yet_competent",
      feedback: "Redo",
      assessedAt: at(0),
      criteriaCalls: [{ name: "A", competent: false, comment: "x", evidenceAssetIds: ["f1"] }],
    },
  ]);
  assert.deepEqual(
    v.attempts.map((a) => a.attemptNo),
    [1, 2],
  );
  assert.equal(v.outcome, "competent");
  assert.deepEqual(v.stillToDemonstrate, []);
  assert.equal(v.attemptsLeft, MAX_ATTEMPTS - 2);
  assert.equal(v.attempts[0].criteria[0].evidenceCount, 1);
  const w = candidateAttemptView([
    {
      attemptNo: 1,
      overallOutcome: "not_yet_competent",
      feedback: null,
      assessedAt: at(0),
      criteriaCalls: [
        { name: "A", competent: false },
        { name: "B", competent: true },
      ],
    },
  ]);
  assert.deepEqual(w.stillToDemonstrate, ["A"]);
  assert.equal(candidateAttemptView([]).outcome, null);
});

test("portfolio groups sign-off, accepted evidence and practical results per competency", () => {
  const p = buildPortfolio({
    student: { fullName: "A B", studentNumber: "S1", programme: "Welding" },
    records: [
      {
        competency: "Arc welding",
        level: "competent",
        achievedAt: at(1),
        trainerVerified: true,
        industryVerified: true,
        summary: "ok",
      },
    ],
    evidence: [
      {
        competency: "Arc welding",
        description: "Weld photo",
        status: "accepted",
        submittedAt: at(0),
        reviewNote: null,
        files: [{ name: "w.jpg", kind: "image", sizeBytes: 10 }],
      },
      {
        competency: "Arc welding",
        description: "Retry",
        status: "pending",
        submittedAt: at(2),
        reviewNote: null,
        files: [],
      },
      {
        competency: "Brazing",
        description: "Joint",
        status: "rejected",
        submittedAt: at(0),
        reviewNote: "blurry",
        files: [],
      },
    ],
    assessments: [
      {
        competency: "Arc welding",
        assessment: "Practical 1",
        attemptNo: 1,
        outcome: "competent",
        assessedAt: at(1),
      },
    ],
  });
  assert.equal(p.summary.competencies, 2);
  assert.equal(p.summary.achieved, 1);
  assert.equal(p.summary.evidenceAccepted, 1);
  const arc = p.competencies.find((c) => c.name === "Arc welding")!;
  assert.deepEqual(arc.verifiedBy, ["trainer", "industry"]);
  assert.equal(arc.pendingEvidence, 1);
  assert.equal(arc.practicalAssessments.length, 1);
  const braze = p.competencies.find((c) => c.name === "Brazing")!;
  assert.equal(braze.level, "not yet recorded");
  assert.equal(braze.achieved, false);
  assert.equal(braze.acceptedEvidence.length, 0);
});

test("history is newest first", () => {
  const h = competencyHistory([
    { at: at(1), kind: "evidence", competency: "A", text: "x" },
    { at: at(5), kind: "signoff", competency: "A", text: "y" },
  ]);
  assert.equal(h[0].text, "y");
});

// ---- simulation / virtual lab (SIM) ----
import {
  activityCatalogue,
  attemptHistory,
  classifyActivity,
  cohortReport,
  unitProgress,
} from "../src/integration/sim-rules.js";

const act = (type: string, h: number, unitId: string | null = "u1") => ({
  activityType: type,
  occurredAt: at(h),
  unitId,
});
const res = (id: string, outcome: string, status: string, h: number, extra: object = {}) => ({
  id,
  unitId: "u1",
  outcome,
  status,
  decidedAt: at(h),
  competencyCode: "C1",
  feedback: "fb",
  supersedesResultId: null,
  ...extra,
});

test("activity types are classified by suffix", () => {
  assert.equal(classifyActivity("scenario.started"), "started");
  assert.equal(classifyActivity("Scenario.Completed"), "completed");
  assert.equal(classifyActivity("transaction.posted"), "other");
});

test("unit progress: approved result decides, then pending review, then activity", () => {
  assert.equal(unitProgress([], []).status, "not_started");
  assert.equal(unitProgress([act("scenario.started", 1)], []).status, "in_progress");
  assert.equal(
    unitProgress([act("scenario.started", 1)], [res("r1", "COMPETENT", "PENDING_APPROVAL", 2)])
      .status,
    "awaiting_review",
  );
  assert.equal(unitProgress([], [res("r1", "COMPETENT", "APPROVED", 2)]).status, "competent");
  assert.equal(
    unitProgress([], [res("r1", "NOT_YET_COMPETENT", "APPROVED", 2)]).status,
    "not_yet_competent",
  );
  // a rejected result is not an attempt; a reversed one stops counting as competent
  assert.equal(
    unitProgress([act("scenario.started", 1)], [res("r1", "COMPETENT", "REJECTED", 2)]).attempts,
    0,
  );
  assert.equal(
    unitProgress([act("x.started", 1)], [res("r1", "COMPETENT", "REVERSED", 2)]).status,
    "in_progress",
  );
  const p = unitProgress([act("a.started", 1), act("a.completed", 3), act("b.started", 5)], []);
  assert.deepEqual([p.started, p.completed, p.activities], [2, 1, 3]);
  assert.equal(p.lastActivityAt!.getTime(), at(5).getTime());
});

test("attempt history is ordered, flags superseded results and hides feedback until reviewed", () => {
  const h = attemptHistory([
    res("r2", "COMPETENT", "PENDING_APPROVAL", 10, { supersedesResultId: "r1" }),
    res("r1", "NOT_YET_COMPETENT", "APPROVED", 1),
  ]);
  assert.deepEqual(
    h.map((x) => x.resultId),
    ["r1", "r2"],
  );
  assert.equal(h[0].superseded, true);
  assert.equal(h[1].superseded, false);
  assert.equal(h[0].feedback, "fb");
  assert.equal(h[1].feedback, null);
});

test("cohort report counts states and attempts to competent", () => {
  const r = cohortReport([
    {
      studentId: "a",
      activities: [act("x.started", 1)],
      results: [res("1", "NOT_YET_COMPETENT", "APPROVED", 2), res("2", "COMPETENT", "APPROVED", 5)],
    },
    { studentId: "b", activities: [], results: [] },
    {
      studentId: "c",
      activities: [act("x.started", 1)],
      results: [res("3", "COMPETENT", "PENDING_APPROVAL", 2)],
    },
    { studentId: "d", activities: [act("x.started", 1)], results: [] },
  ]);
  assert.equal(r.students, 4);
  assert.equal(r.started, 3);
  assert.equal(r.notStarted, 1);
  assert.equal(r.awaitingReview, 1);
  assert.equal(r.inProgress, 1);
  // student a's latest APPROVED result is competent, reached on attempt 2
  assert.equal(r.competent, 1);
  assert.equal(r.avgAttemptsToCompetent, 2);
  assert.equal(r.competentPercentOfStarted, 33.3);
  assert.equal(cohortReport([]).competentPercentOfStarted, null);
});

test("catalogue lists activity types in use, most common first", () => {
  const c = activityCatalogue([
    act("b.started", 1),
    act("a.completed", 2, "u2"),
    act("a.completed", 3),
    act("a.completed", 4, null),
  ]);
  assert.equal(c[0].activityType, "a.completed");
  assert.equal(c[0].count, 3);
  assert.equal(c[0].units, 2);
  assert.equal(c[0].kind, "completed");
  assert.equal(c[1].activityType, "b.started");
});
