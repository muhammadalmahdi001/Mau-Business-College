import test from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/lib/a33-cba-rules.ts";
const now = new Date("2026-10-28T10:00:00Z");
const d = (n: number) => new Date(now.getTime() + n * 86_400_000);
const task = (t: string) => ({ text: t });

test("CBA004: scenarios need context and tasks; booking and outcome rules", () => {
  const ok = {
    title: "Isolate a faulty circuit",
    context: "A domestic consumer unit trips repeatedly in a rental flat.",
    tasks: [task("Identify the fault"), task("Isolate safely")],
    workplaceType: "simulated",
  };
  assert.equal(C.scenarioProblem(ok), null);
  assert.match(C.scenarioProblem({ ...ok, context: "short" })!, /context/);
  assert.match(C.scenarioProblem({ ...ok, tasks: [] })!, /1 to 15/);
  assert.match(C.scenarioProblem({ ...ok, workplaceType: "x" })!, /Pick/);
  const run = {
    scenarioStatus: "published",
    scheduledFor: d(1),
    assessorAuthorised: true,
    alreadyBooked: false,
  };
  assert.equal(C.scenarioRunProblem(run, now), null);
  assert.match(C.scenarioRunProblem({ ...run, scenarioStatus: "draft" }, now)!, /Publish/);
  assert.match(C.scenarioRunProblem({ ...run, assessorAuthorised: false }, now)!, /not authorised/);
  assert.match(C.scenarioRunProblem({ ...run, alreadyBooked: true }, now)!, /open booking/);
  const obs = [
    { task: 1, met: true },
    { task: 2, met: true },
  ];
  assert.equal(
    C.scenarioOutcomeProblem({
      status: "booked",
      observations: obs,
      taskCount: 2,
      outcome: "competent",
    }),
    null,
  );
  assert.match(
    C.scenarioOutcomeProblem({
      status: "booked",
      observations: [obs[0]],
      taskCount: 2,
      outcome: "competent",
    })!,
    /every task/,
  );
  assert.match(
    C.scenarioOutcomeProblem({
      status: "booked",
      observations: [obs[0], { task: 2, met: false }],
      taskCount: 2,
      outcome: "competent",
    })!,
    /unmet/,
  );
  assert.match(
    C.scenarioOutcomeProblem({
      status: "completed",
      observations: obs,
      taskCount: 2,
      outcome: "competent",
    })!,
    /already/,
  );
});
test("CBA010/022: declaration must match; authenticity review needs declaration and detail", () => {
  assert.equal(C.declarationProblem(C.DECLARATION_TEXT), null);
  assert.match(C.declarationProblem("I agree")!, /exactly/);
  assert.match(
    C.authenticityReviewProblem({
      method: "interview",
      outcome: "authentic",
      note: null,
      hasDeclaration: false,
    })!,
    /declaration/,
  );
  assert.match(
    C.authenticityReviewProblem({
      method: "gut feeling",
      outcome: "authentic",
      note: null,
      hasDeclaration: true,
    })!,
    /how authenticity/,
  );
  assert.match(
    C.authenticityReviewProblem({
      method: "interview",
      outcome: "doubtful",
      note: "odd",
      hasDeclaration: true,
    })!,
    /concern/,
  );
  assert.equal(
    C.authenticityReviewProblem({
      method: "work_sample",
      outcome: "authentic",
      note: null,
      hasDeclaration: true,
    }),
    null,
  );
});
test("CBA015: resubmission only for rejected evidence, max three attempts", () => {
  const ok = {
    status: "rejected",
    attemptsSoFar: 0,
    description: "Added the signed supervisor statement",
    fileCount: 1,
    url: null,
  };
  assert.equal(C.resubmissionProblem(ok), null);
  assert.match(C.resubmissionProblem({ ...ok, status: "pending" })!, /rejected/);
  assert.match(C.resubmissionProblem({ ...ok, attemptsSoFar: 2 })!, /twice/);
  assert.match(C.resubmissionProblem({ ...ok, fileCount: 0 })!, /Attach/);
  assert.match(C.resubmissionProblem({ ...ok, description: "fixed" })!, /what you changed/);
});
test("CBA017: authorisation validity window", () => {
  const ok = {
    validFrom: d(-10),
    validTo: d(300),
    qualificationRef: "TAE40116",
    awardingBody: "NITA",
  };
  assert.equal(C.authorizationProblem(ok, now), null);
  assert.match(C.authorizationProblem({ ...ok, validTo: d(-1) }, now)!, /expired/);
  assert.match(C.authorizationProblem({ ...ok, validTo: d(3000) }, now)!, /five years/);
  assert.match(C.authorizationProblem({ ...ok, awardingBody: " " }, now)!, /awarding body/);
  assert.equal(
    C.authorizationActive({ status: "active", validFrom: d(-1), validTo: d(1) }, now),
    true,
  );
  assert.equal(
    C.authorizationActive({ status: "revoked", validFrom: d(-1), validTo: d(1) }, now),
    false,
  );
  assert.equal(
    C.authorizationActive({ status: "active", validFrom: d(1), validTo: d(9) }, now),
    false,
  );
});
test("CBA021/023: VASC outcome and the preconditions for accepting", () => {
  const all = { valid: true, authentic: true, sufficient: true, current: true };
  assert.deepEqual(C.validityOutcome(all), { decision: "accepted", failed: [] });
  assert.deepEqual(C.validityOutcome({ ...all, sufficient: false, current: false }), {
    decision: "rejected",
    failed: ["sufficient", "current"],
  });
  const base = {
    status: "pending",
    hasDeclaration: true,
    authenticityOutcome: "authentic",
    currencyStatus: "current",
    v: all,
    note: null,
  };
  assert.equal(C.validityProblem(base), null);
  assert.match(C.validityProblem({ ...base, hasDeclaration: false })!, /declaration/);
  assert.match(
    C.validityProblem({ ...base, authenticityOutcome: "doubtful" })!,
    /authenticity review/,
  );
  assert.match(C.validityProblem({ ...base, currencyStatus: "stale" })!, /currency/);
  assert.match(C.validityProblem({ ...base, v: { ...all, sufficient: false } })!, /not sufficient/);
  assert.match(C.validityProblem({ ...base, status: "accepted" })!, /already decided/);
  assert.equal(C.currencyStatus(new Date("2025-06-01"), 24, now), "current");
  assert.equal(C.currencyStatus(new Date("2024-01-01"), 24, now), "stale");
  assert.match(C.currencyProblem({ evidenceDate: d(2), maxAgeMonths: 24 }, now)!, /future/);
  assert.match(C.currencyProblem({ evidenceDate: d(-2), maxAgeMonths: 1 }, now)!, /3 and 120/);
});
test("CBA024/025: moderation sample, moderator and independent reviewer rules", () => {
  const ids = Array.from({ length: 20 }, (_, i) => `e${i}`);
  const a = C.pickModerationSample(ids, 20, "s"),
    b = C.pickModerationSample(ids, 20, "s");
  assert.deepEqual(a, b);
  assert.ok(a.length >= 1);
  assert.ok(C.pickModerationSample(["x"], 5, "s").length === 1);
  assert.deepEqual(C.pickModerationSample([], 50, "s"), []);
  assert.match(
    C.moderationProblem({
      status: "pending",
      assessorId: "a",
      moderatorId: "a",
      outcome: "agree",
      note: null,
    })!,
    /own assessment/,
  );
  assert.match(
    C.moderationProblem({
      status: "pending",
      assessorId: "a",
      moderatorId: "m",
      outcome: "disagree",
      note: "no",
    })!,
    /Explain/,
  );
  assert.equal(
    C.moderationProblem({
      status: "pending",
      assessorId: "a",
      moderatorId: "m",
      outcome: "agree",
      note: null,
    }),
    null,
  );
  assert.match(
    C.independentReviewProblem({
      reviewerId: "a",
      assessorId: "a",
      moderatorId: "m",
      studentUserId: "s",
      outcome: "upheld",
      note: "reasons given here ok",
    })!,
    /independent/,
  );
  assert.equal(
    C.independentReviewProblem({
      reviewerId: "r",
      assessorId: "a",
      moderatorId: "m",
      studentUserId: "s",
      outcome: "overturned",
      note: "Evidence met all four tests",
    }),
    null,
  );
});
test("CBA029/030/032: sessions, booking, attendance window and incident severity", () => {
  const ok = {
    startsAt: d(2),
    endsAt: new Date(d(2).getTime() + 3 * 3_600_000),
    capacity: 12,
    venue: "Workshop 2",
    assessorClash: false,
    venueClash: false,
  };
  assert.equal(C.practicalSessionProblem(ok, now), null);
  assert.match(C.practicalSessionProblem({ ...ok, assessorClash: true }, now)!, /assessor/);
  assert.match(C.practicalSessionProblem({ ...ok, venueClash: true }, now)!, /venue/);
  assert.match(C.practicalSessionProblem({ ...ok, capacity: 100 }, now)!, /1 and 60/);
  assert.match(
    C.bookingProblem({ status: "scheduled", booked: 12, capacity: 12, already: false })!,
    /full/,
  );
  assert.match(
    C.bookingProblem({ status: "cancelled", booked: 0, capacity: 5, already: false })!,
    /not open/,
  );
  assert.equal(
    C.bookingProblem({ status: "scheduled", booked: 1, capacity: 5, already: false }),
    null,
  );
  assert.match(
    C.attendanceProblem({ state: "present", sessionStart: d(1), now, booked: true })!,
    /opens 30 minutes/,
  );
  assert.match(
    C.attendanceProblem({ state: "late", sessionStart: now, now, booked: false })!,
    /not booked/,
  );
  assert.equal(
    C.attendanceProblem({ state: "absent", sessionStart: now, now, booked: true }),
    null,
  );
  assert.equal(C.incidentSeverity("injury", false), "high");
  assert.equal(C.incidentSeverity("equipment", true), "high");
  assert.equal(C.incidentSeverity("safety", false), "medium");
  assert.equal(C.incidentSeverity("other", false), "low");
  assert.match(
    C.incidentProblem({ kind: "fire", description: "x".repeat(30), severity: "low" })!,
    /kind/,
  );
  assert.match(
    C.incidentCloseProblem({ status: "open", severity: "high", actionTaken: "" })!,
    /action/,
  );
  assert.equal(
    C.incidentCloseProblem({
      status: "open",
      severity: "low",
      actionTaken: "Workstation cleaned and re-inspected",
    }),
    null,
  );
});
test("CBA033/034: retention, holds and two-person audit export", () => {
  assert.equal(C.evidenceRetentionDue(new Date("2020-01-01"), 60, now, false), true);
  assert.equal(C.evidenceRetentionDue(new Date("2020-01-01"), 60, now, true), false);
  assert.equal(C.evidenceRetentionDue(new Date("2024-01-01"), 60, now, false), false);
  assert.match(C.retentionMonthsProblem(12)!, /3 to 20/);
  assert.equal(C.retentionMonthsProblem(60), null);
  assert.match(C.holdProblem({ reason: "x", alreadyHeld: false })!, /why/);
  assert.match(C.holdProblem({ reason: "Pending appeal 2026-14", alreadyHeld: true })!, /already/);
  assert.match(
    C.auditExportRequestProblem({ purpose: "audit", programmeId: "p", evidenceIds: null })!,
    /purpose/,
  );
  assert.match(
    C.auditExportRequestProblem({
      purpose: "NITA verification audit 2026",
      programmeId: null,
      evidenceIds: null,
    })!,
    /programme/,
  );
  assert.match(
    C.auditExportDecisionProblem({ status: "requested", requestedById: "a" }, "a", true)!,
    /second person/,
  );
  assert.equal(
    C.auditExportDecisionProblem({ status: "requested", requestedById: "a" }, "b", true),
    null,
  );
  assert.match(
    C.exportUsable({ status: "requested", expiresAt: null, deliveredAt: null }, now)!,
    /not approved/,
  );
  assert.match(
    C.exportUsable({ status: "approved", expiresAt: d(1), deliveredAt: now }, now)!,
    /already delivered/,
  );
  assert.match(
    C.exportUsable({ status: "approved", expiresAt: d(-1), deliveredAt: null }, now)!,
    /expired/,
  );
  assert.equal(
    C.exportUsable({ status: "approved", expiresAt: d(1), deliveredAt: null }, now),
    null,
  );
  assert.equal(C.manifestChecksum([{ a: 1 }]), C.manifestChecksum([{ a: 1 }]));
  assert.notEqual(C.manifestChecksum([{ a: 1 }]), C.manifestChecksum([{ a: 2 }]));
});
test("CBA014: element progress summary", () => {
  const els = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(
    C.progressSummary(els, [
      { elementId: "a", status: "achieved" },
      { elementId: "b", status: "in_progress" },
    ]),
    { total: 3, achieved: 1, inProgress: 1, percent: 33, state: "partial" },
  );
  assert.equal(
    C.progressSummary(
      els,
      els.map((e) => ({ elementId: e.id, status: "achieved" })),
    ).state,
    "complete",
  );
  assert.equal(C.progressSummary([], []).state, "no_elements");
  assert.equal(C.progressSummary(els, []).state, "not_started");
  assert.match(C.progressProblem({ status: "achieved", hasEvidence: false })!, /accepted evidence/);
  assert.match(C.progressProblem({ status: "done", hasEvidence: true })!, /not_started/);
  assert.equal(C.progressProblem({ status: "in_progress", hasEvidence: false }), null);
});
