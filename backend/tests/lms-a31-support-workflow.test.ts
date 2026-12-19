import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/support-workflow-rules.ts";
const now = new Date("2026-10-26T10:00:00Z");
const d = (n: number) => new Date(now.getTime() + n * 86_400_000);
test("SUP010: escalation needs a reason, an unresolved and not-yet-escalated ticket", () => {
  assert.match(R.escalationProblem({ status: "resolved" }, "long enough reason")!, /Reopen/);
  assert.match(R.escalationProblem({ status: "escalated" }, "long enough reason")!, /already/);
  assert.match(R.escalationProblem({ status: "open" }, "short")!, /reason/);
  assert.equal(
    R.escalationProblem({ status: "in_progress" }, "student is at risk of missing exam"),
    null,
  );
  assert.equal(R.escalatedPriority("normal"), "high");
  assert.equal(R.escalatedPriority("urgent"), "urgent");
});
test("SUP011: reassignment checks", () => {
  const t = { status: "open", assignedToId: "a" };
  assert.match(R.reassignProblem(t, "a", true, "going on leave today")!, /already/);
  assert.match(R.reassignProblem(t, "b", false, "going on leave today")!, /cannot be assigned/);
  assert.match(
    R.reassignProblem({ status: "resolved", assignedToId: null }, "b", true, "x")!,
    /resolved/,
  );
  assert.equal(R.reassignProblem(t, "b", true, "going on leave today"), null);
});
test("SUP013: reopen only within 14 days, twice at most, with a reason", () => {
  const t = { status: "resolved", resolvedAt: d(-3) };
  assert.equal(R.reopenProblem(t, 0, "problem has come back", now), null);
  assert.match(
    R.reopenProblem({ status: "open", resolvedAt: null }, 0, "problem has come back", now)!,
    /resolved/,
  );
  assert.match(
    R.reopenProblem({ ...t, resolvedAt: d(-20) }, 0, "problem has come back", now)!,
    /14 days/,
  );
  assert.match(R.reopenProblem(t, 2, "problem has come back", now)!, /twice/);
  assert.match(R.reopenProblem(t, 0, "no", now)!, /reason/);
});
test("SUP017-021: referral type decides who can receive it", () => {
  assert.equal(R.referralProblem("library", "LIBRARIAN", "needs journal access", 0), null);
  assert.match(R.referralProblem("technical", "COUNSELLOR", "cannot log in", 0)!, /ict admin/);
  assert.match(R.referralProblem("accessibility", "COUNSELLOR", "ok", 0)!, /note/);
  assert.match(R.referralProblem("assessment", "REGISTRAR", "resit query", 1)!, /already an open/);
  assert.match(R.referralProblem("medical", "COUNSELLOR", "xx note", 0)!, /type/);
  assert.match(R.referralProblem("academic", null, "xx note", 0)!, /who/);
  assert.match(R.referralMoveProblem("open", "completed", "done")!, /cannot become/);
  assert.equal(R.referralMoveProblem("accepted", "completed", "booked a tutor"), null);
  assert.match(R.referralMoveProblem("open", "declined", "")!, /what happened/);
});
test("SUP014: SLA targets stay ordered and sane", () => {
  assert.equal(R.checkSlaTargets({ urgent: 2, high: 6 }), null);
  assert.match(R.checkSlaTargets({ urgent: 0 })!, /1 to 720/);
  assert.match(R.checkSlaTargets({ urgent: 30 })!, /longer/);
  assert.match(R.checkSlaTargets({ low: 10 })!, /longer/);
});
test("SUP027: workload groups open tickets per assignee, oldest and overdue first", () => {
  const w = R.workload(
    [
      { assigneeId: "a", status: "open", overdue: true, createdAt: d(-5) },
      { assigneeId: "a", status: "escalated", overdue: false, createdAt: d(-1) },
      { assigneeId: "b", status: "open", overdue: false, createdAt: d(-2) },
      { assigneeId: null, status: "open", overdue: false, createdAt: d(-1) },
      { assigneeId: "a", status: "resolved", overdue: false, createdAt: d(-9) },
    ],
    now,
  );
  assert.equal(w.totalOpen, 4);
  assert.equal(w.unassigned, 1);
  assert.equal(w.list[0].assigneeId, "a");
  assert.equal(w.list[0].open, 2);
  assert.equal(w.list[0].oldestDays, 5);
});
test("SUP033: notices validate and are active only inside their window", () => {
  const n = {
    title: "Counselling closed",
    body: "Closed for staff training.",
    startsAt: d(1),
    endsAt: d(2),
  };
  assert.equal(R.noticeProblem(n), null);
  assert.match(R.noticeProblem({ ...n, endsAt: d(0) })!, /end after/);
  assert.match(R.noticeProblem({ ...n, endsAt: d(200) })!, /90 days/);
  assert.equal(R.noticeActive({ startsAt: d(-1), endsAt: d(1), retractedAt: null }, now), true);
  assert.equal(R.noticeActive({ startsAt: d(-1), endsAt: d(1), retractedAt: d(0) }, now), false);
  assert.equal(R.noticeActive({ startsAt: d(1), endsAt: d(2), retractedAt: null }, now), false);
});
test("SUP030: audit trail merges sources in time order and never exposes note text", () => {
  const a = R.auditTrail(
    [{ createdAt: d(-2), actorId: "u", type: "status", fromValue: "open", toValue: "escalated" }],
    [{ createdAt: d(-1), createdById: "u", type: "library", status: "open" }],
    [{ createdAt: d(-3), authorId: "s", internal: true }],
  );
  assert.deepEqual(
    a.map((x) => x.kind),
    ["internal_note", "status", "referral"],
  );
  assert.equal(a[0].detail, "staff note added");
});
