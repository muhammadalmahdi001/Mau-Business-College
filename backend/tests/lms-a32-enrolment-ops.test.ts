import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/enrolment-ops-rules.ts";
const now = new Date("2026-10-27T10:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86_400_000);

test("ENR013: legal status moves and reasons", () => {
  assert.equal(R.transitionProblem("in_progress", "completed"), null);
  assert.equal(R.transitionProblem("withdrawn", "in_progress"), null);
  assert.match(R.transitionProblem("completed", "withdrawn")!, /cannot move/);
  assert.match(R.transitionProblem("in_progress", "in_progress")!, /already/);
  assert.match(R.transitionProblem("in_progress", "paused")!, /not an enrolment status/);
  assert.equal(R.requiresReason("withdrawn"), true);
  assert.equal(R.requiresReason("completed"), false);
});
test("ENR012: windows validate and classify", () => {
  assert.match(R.windowProblem({ startsAt: null, endsAt: null }, now)!, /start date/);
  assert.match(R.windowProblem({ startsAt: day(5), endsAt: day(2) }, now)!, /after the start/);
  assert.match(R.windowProblem({ startsAt: null, endsAt: day(-5) }, now)!, /past/);
  assert.equal(R.windowProblem({ startsAt: day(-1), endsAt: day(30) }, now), null);
  assert.equal(R.windowState(null, now), "open");
  assert.equal(R.windowState({ startsAt: day(2), endsAt: null }, now), "not_started");
  assert.equal(R.windowState({ startsAt: null, endsAt: day(-1) }, now), "ended");
});
test("ENR018/019/028: hold input, lifting and student explanations", () => {
  assert.match(R.holdProblem({ reasonCode: "weather" })!, /Pick a reason/);
  assert.match(R.holdProblem({ reasonCode: "other" })!, /Say what/);
  assert.equal(R.holdProblem({ reasonCode: "fees" }), null);
  assert.match(R.studentExplanation("fees"), /fee balance/);
  assert.equal(R.studentExplanation("fees", "Custom words"), "Custom words");
  assert.match(R.studentExplanation("nonsense"), /contact the registry/);
  assert.match(R.liftProblem({ status: "lifted" }, "ok")!, /already lifted/);
  assert.match(R.liftProblem({ status: "active" }, " ")!, /why access/);
  assert.equal(R.liftProblem({ status: "active" }, "paid"), null);
});
test("ENR027/029: the access decision follows holds, status, policy and dates", () => {
  const base = {
    status: "in_progress",
    window: null,
    activeHold: null,
    policy: R.DEFAULT_POLICY,
    now,
  };
  assert.equal(R.decideAccess(base).allowed, true);
  const held = R.decideAccess({
    ...base,
    activeHold: { reasonCode: "fees", studentMessage: "Pay fees" },
  });
  assert.deepEqual(
    [held.allowed, held.reasonCode, held.studentMessage],
    [false, "hold:fees", "Pay fees"],
  );
  assert.equal(R.decideAccess({ ...base, status: "withdrawn" }).reasonCode, "withdrawn");
  assert.equal(R.decideAccess({ ...base, status: "completed" }).allowed, true);
  assert.equal(
    R.decideAccess({
      ...base,
      status: "completed",
      policy: { ...R.DEFAULT_POLICY, allowCompletedReadOnly: false },
    }).allowed,
    false,
  );
  assert.equal(
    R.decideAccess({ ...base, window: { startsAt: day(3), endsAt: null } }).reasonCode,
    "window_not_started",
  );
  assert.match(
    R.decideAccess({ ...base, window: { startsAt: null, endsAt: day(-2) } }).studentMessage!,
    /ended on 2026-10-25/,
  );
  assert.equal(
    R.decideAccess({
      ...base,
      window: { startsAt: null, endsAt: day(-2) },
      policy: { ...R.DEFAULT_POLICY, enforceWindows: false },
    }).allowed,
    true,
  );
  assert.equal(
    R.decideAccess({
      ...base,
      activeHold: { reasonCode: "fees", studentMessage: "x" },
      policy: { ...R.DEFAULT_POLICY, enforceHolds: false },
    }).allowed,
    true,
  );
  assert.deepEqual(R.normalisePolicy({ blockWithdrawn: "yes", enforceHolds: false }), {
    ...R.DEFAULT_POLICY,
    enforceHolds: false,
  });
  assert.deepEqual(R.normalisePolicy(null), R.DEFAULT_POLICY);
});
test("ENR015: late enrolment", () => {
  assert.deepEqual(R.lateness(null, now), { late: false, daysLate: 0 });
  assert.deepEqual(R.lateness(day(-10), now), { late: false, daysLate: 0 });
  assert.deepEqual(R.lateness(day(-20), now), { late: true, daysLate: 6 });
  assert.match(R.lateRequestProblem({ reason: "short", daysLate: 3 })!, /sentence/);
  assert.match(
    R.lateRequestProblem({ reason: "I was in hospital for weeks", daysLate: 90 })!,
    /registrar exception/,
  );
  assert.equal(R.lateRequestProblem({ reason: "I was in hospital for weeks", daysLate: 10 }), null);
  assert.match(R.lateDecisionProblem("approved", true, null)!, /already been decided/);
  assert.match(R.lateDecisionProblem("pending", false, "")!, /reason/);
  assert.equal(R.lateDecisionProblem("pending", true, ""), null);
});
test("ENR025: exceptions need a reason and a different resolver", () => {
  assert.match(R.exceptionProblem({ kind: "magic", reason: "long enough reason" })!, /kind/);
  assert.match(R.exceptionProblem({ kind: "other", reason: "short" })!, /Explain/);
  assert.equal(
    R.exceptionProblem({ kind: "capacity_override", reason: "Room has space for one more" }),
    null,
  );
  assert.match(R.resolutionProblem("open", "a", "a", "done")!, /different person/);
  assert.match(R.resolutionProblem("open", "a", "b", " ")!, /outcome/);
  assert.match(R.resolutionProblem("resolved", "a", "b", "x")!, /already/);
  assert.equal(R.resolutionProblem("open", "a", "b", "approved by dean"), null);
});
test("ENR017: audit access is short, purposeful and scoped", () => {
  const ok = { purpose: "Annual moderation sample check", expiresAt: day(10), courseId: "c1" };
  assert.equal(R.auditAccessProblem(ok, now), null);
  assert.match(
    R.auditAccessProblem({ ...ok, courseId: null, studentId: null }, now)!,
    /student or the course/,
  );
  assert.match(R.auditAccessProblem({ ...ok, purpose: "x" }, now)!, /purpose/);
  assert.match(R.auditAccessProblem({ ...ok, expiresAt: day(45) }, now)!, /30 days/);
  assert.match(R.auditAccessProblem({ ...ok, expiresAt: day(-1) }, now)!, /future/);
  assert.equal(R.auditAccessActive({ expiresAt: day(1), revokedAt: null }, now), true);
  assert.equal(R.auditAccessActive({ expiresAt: day(1), revokedAt: now }, now), false);
});
test("ENR006: allocation validation and counts", () => {
  assert.match(R.allocationProblem({})!, /cohort, a class group/);
  assert.match(R.allocationProblem({ cohortCode: "!!" })!, /Cohort codes/);
  assert.equal(R.allocationProblem({ cohortCode: "2026-JAN", classGroup: "Group A" }), null);
  assert.deepEqual(
    R.groupCounts([
      { cohortCode: "A1", classGroup: "G1" },
      { cohortCode: "A1", classGroup: "G1" },
      { cohortCode: "A1", classGroup: null },
    ]),
    [
      { group: "A1 / G1", count: 2 },
      { group: "A1 / —", count: 1 },
    ],
  );
});
test("ENR007/008/022: transfers and completion", () => {
  const t = {
    status: "in_progress",
    fromCourseId: "c1",
    toCourseId: "c2",
    toUnitId: "u",
    unitId: "u",
  };
  assert.equal(R.transferProblem(t), null);
  assert.match(R.transferProblem({ ...t, status: "withdrawn" })!, /live enrolment/);
  assert.match(R.transferProblem({ ...t, toUnitId: "x" })!, /same unit/);
  assert.match(R.transferProblem({ ...t, toCourseId: "c1" })!, /already in that course/);
  assert.equal(R.completionReady({ status: "in_progress", percentComplete: 100 }), true);
  assert.equal(R.completionReady({ status: "in_progress", percentComplete: 80 }), false);
  assert.equal(R.completionReady({ status: "completed", percentComplete: 100 }), false);
});
test("ENR020: notices read well for each change", () => {
  assert.match(
    R.changeNotice("status", { unit: "BUS101 Intro", to: "in_progress" }).body,
    /in BUS101 Intro is now in progress/,
  );
  assert.equal(R.changeNotice("suspended", { message: "Pay fees" }).body, "Pay fees");
  assert.equal(
    R.changeNotice("late_decision", { approved: false }).title,
    "Late enrolment not approved",
  );
  assert.match(R.changeNotice("transferred", { to: "Evening class" }).body, /Evening class/);
});
test("ENR014/030: reconciliation, alerts and backoff", () => {
  const rows = [
    {
      enrollmentId: "a",
      status: "in_progress",
      courseId: null,
      courseEngine: null,
      hasOpenFailure: false,
      hasActiveHold: false,
      windowEnded: false,
    },
    {
      enrollmentId: "b",
      status: "withdrawn",
      courseId: "c",
      courseEngine: "MOODLE",
      hasOpenFailure: true,
      hasActiveHold: true,
      windowEnded: false,
    },
    {
      enrollmentId: "c",
      status: "in_progress",
      courseId: "c",
      courseEngine: null,
      hasOpenFailure: false,
      hasActiveHold: false,
      windowEnded: true,
    },
  ];
  const r = R.reconcile(rows);
  assert.equal(r.issues.length, 4);
  assert.deepEqual(r.totals, { in_progress: 2, withdrawn: 1 });
  const f = (o: any) => ({
    id: "x",
    attempts: 1,
    status: "open",
    createdAt: now,
    alertedAt: null,
    ...o,
  });
  assert.equal(
    R.failuresNeedingAlert(
      [
        f({ attempts: 3 }),
        f({}),
        f({ createdAt: day(-1) }),
        f({ alertedAt: now }),
        f({ status: "resolved", attempts: 9 }),
      ],
      now,
    ).length,
    2,
  );
  assert.deepEqual([1, 2, 3, 10].map(R.retryBackoffMinutes), [5, 10, 20, 240]);
});
