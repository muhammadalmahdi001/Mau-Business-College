// A18 — quality-review and external-examiner rules. Pure; no database.
import test from "node:test";
import assert from "node:assert/strict";
import {
  REVIEW_KINDS,
  actionProblem,
  actionStatusProblem,
  assigneeProblem,
  dashboard,
  evidenceUrlProblem,
  eventCsvRows,
  isOverdue,
  nextStatus,
  parseDue,
  reviewCsvRows,
} from "../src/lib/quality-review-rules.js";
import {
  appointmentProblem,
  assignmentState,
  coversCourse,
  feedbackProblem,
  findGrant,
  outcomeProblem,
  overlapProblem,
  responseProblem,
  type AssignmentRow,
} from "../src/lib/examiner-rules.js";

const now = new Date("2026-10-22T09:00:00Z");
const d = (s: string) => new Date(s + "T00:00:00Z");
const note = "a proper written note";

test("every review kind has a code, a subject type and reviewer roles", () => {
  assert.equal(new Set(REVIEW_KINDS.map((k) => k.key)).size, REVIEW_KINDS.length);
  for (const k of REVIEW_KINDS) {
    assert.ok(k.codes.length && k.reviewerRoles.length && k.label);
  }
});

test("sign-off needs the reviewer, a note, and someone other than the requester", () => {
  const r = { status: "in_review", requestedById: "req", assigneeId: "rev" };
  assert.equal(actionProblem("approve", r, { id: "rev", role: "QA_OFFICER" }, { note }), null);
  assert.match(
    actionProblem("approve", r, { id: "rev", role: "QA_OFFICER" }, { note: "ok" })!,
    /note/,
  );
  assert.match(
    actionProblem("approve", r, { id: "other", role: "TRAINER" }, { note })!,
    /Only the named reviewer/,
  );
  assert.match(
    actionProblem(
      "approve",
      { ...r, assigneeId: "req" },
      { id: "req", role: "SUPER_ADMIN" },
      { note },
    )!,
    /someone else/,
  );
  assert.match(
    actionProblem("approve", r, { id: "rev", role: "QA_OFFICER" }, { note, openActions: 2 })!,
    /2 open corrective actions/,
  );
});

test("states only move along the allowed paths", () => {
  const who = { id: "m", role: "QA_OFFICER" };
  assert.match(
    actionProblem("approve", { status: "requested", requestedById: "x", assigneeId: "m" }, who, {
      note,
    })!,
    /cannot be approved/,
  );
  assert.match(
    actionProblem("start", { status: "requested", requestedById: "x", assigneeId: null }, who)!,
    /Name a reviewer/,
  );
  assert.equal(
    actionProblem("reopen", { status: "approved", requestedById: "x", assigneeId: "m" }, who, {
      note,
    }),
    null,
  );
  assert.match(
    actionProblem(
      "reopen",
      { status: "approved", requestedById: "x", assigneeId: "m" },
      { id: "t", role: "TRAINER" },
      { note },
    )!,
    /quality manager/,
  );
  assert.equal(nextStatus("request_changes"), "changes_requested");
  assert.equal(
    actionProblem("withdraw", { status: "approved", requestedById: "x", assigneeId: null }, who, {
      note,
    }) !== null,
    true,
  );
});

test("assignees must suit the kind, be active and not be the requester", () => {
  assert.equal(assigneeProblem("course_quality", { id: "a", role: "QA_OFFICER" }, "r"), null);
  assert.match(
    assigneeProblem("course_quality", { id: "a", role: "STUDENT" }, "r")!,
    /cannot review/,
  );
  assert.match(
    assigneeProblem("course_quality", { id: "r", role: "QA_OFFICER" }, "r")!,
    /other than/,
  );
  assert.match(
    assigneeProblem("course_quality", { id: "a", role: "QA_OFFICER", active: false }, "r")!,
    /deactivated/,
  );
  assert.match(assigneeProblem("nope", { id: "a", role: "QA_OFFICER" }, "r")!, /Unknown/);
});

test("dashboard counts open, overdue, unassigned and decision time", () => {
  const rows = [
    {
      kind: "course_quality",
      status: "requested",
      dueDate: d("2026-10-01"),
      createdAt: d("2026-09-20"),
      decidedAt: null,
      assigneeId: null,
    },
    {
      kind: "course_quality",
      status: "approved",
      dueDate: null,
      createdAt: d("2026-10-01"),
      decidedAt: d("2026-10-05"),
      assigneeId: "a",
    },
    {
      kind: "programme_review",
      status: "in_review",
      dueDate: d("2026-12-01"),
      createdAt: d("2026-10-10"),
      decidedAt: null,
      assigneeId: "a",
    },
  ];
  const s = dashboard(rows, now);
  assert.deepEqual(
    [s.total, s.open, s.overdue, s.unassigned, s.averageDaysToDecision, s.oldestOpenDays],
    [3, 2, 1, 1, 4, 32],
  );
  assert.equal(isOverdue({ dueDate: d("2026-10-01"), status: "approved" }, now), false);
});

test("evidence links and due dates are validated", () => {
  assert.equal(evidenceUrlProblem("https://x.org/a.pdf"), null);
  assert.equal(evidenceUrlProblem("/uploads/a.pdf"), null);
  assert.ok(evidenceUrlProblem("//evil.com"));
  assert.ok(evidenceUrlProblem("javascript:alert(1)"));
  assert.equal(parseDue("", now).ok, true);
  assert.equal(parseDue("2020-01-01", now).ok, false);
  assert.equal(parseDue("nonsense", now).ok, false);
});

test("corrective actions cannot leave closed or skip verification", () => {
  assert.equal(actionStatusProblem("open", "in_progress"), null);
  assert.match(actionStatusProblem("closed", "open")!, /closed action cannot/);
  assert.ok(actionStatusProblem("open", "verified"));
  assert.ok(actionStatusProblem("open", "open"));
});

test("csv rows carry the register and the trail", () => {
  const rows = reviewCsvRows([
    {
      id: "1",
      kind: "course_quality",
      subjectLabel: "S",
      title: "T",
      status: "in_review",
      requestedBy: "A",
      assignee: "B",
      dueDate: null,
      createdAt: d("2026-10-01"),
      decidedAt: null,
      decisionNote: null,
      evidenceCount: 2,
      openActions: 1,
      closedActions: 0,
    },
  ]);
  assert.equal(rows[0][1], "Course quality review");
  assert.equal(rows[0][4], "in review");
  assert.equal(rows[0][11], 2);
  assert.equal(
    eventCsvRows([
      {
        reviewId: "1",
        createdAt: now,
        actor: "A",
        action: "changes_requested",
        fromStatus: "in_review",
        toStatus: "changes_requested",
        note: null,
      },
    ])[0][3],
    "changes requested",
  );
});

const appt = (o: Partial<AssignmentRow> = {}): AssignmentRow => ({
  id: "a1",
  examinerUserId: "e",
  programmeId: "p1",
  courseId: null,
  validFrom: d("2026-09-01"),
  validTo: d("2027-03-01"),
  status: "active",
  conflictOfInterest: false,
  confidentialityAcceptedAt: d("2026-09-02"),
  ...o,
});

test("an appointment gives access only while active, accepted and in date", () => {
  assert.equal(assignmentState(appt(), now), "active");
  assert.equal(
    assignmentState(
      appt({ status: "invited", conflictOfInterest: null, confidentialityAcceptedAt: null }),
      now,
    ),
    "invited",
  );
  assert.equal(assignmentState(appt({ validTo: d("2026-10-01") }), now), "expired");
  assert.equal(assignmentState(appt({ validFrom: d("2026-11-01") }), now), "upcoming");
  assert.equal(assignmentState(appt({ status: "revoked" }), now), "revoked");
  assert.equal(assignmentState(appt({ confidentialityAcceptedAt: null }), now), "invited"); // a bad row never opens access
  assert.equal(assignmentState(appt({ conflictOfInterest: true }), now), "invited");
});

test("a grant covers its course or its programme and nothing else", () => {
  const c = { id: "c1", programmeId: "p1" };
  assert.equal(coversCourse(appt(), c), true);
  assert.equal(coversCourse(appt({ programmeId: null, courseId: "c1" }), c), true);
  assert.equal(coversCourse(appt({ programmeId: "p2" }), c), false);
  assert.equal(findGrant([appt({ programmeId: "p2" }), appt({ id: "a2" })], c, now)?.id, "a2");
  assert.equal(findGrant([appt({ status: "revoked" })], c, now), null);
});

test("appointments need one scope, sane dates and no overlap", () => {
  const ok = { programmeId: "p", validFrom: d("2026-11-01"), validTo: d("2027-05-01") };
  assert.equal(appointmentProblem(ok, now), null);
  assert.ok(appointmentProblem({ ...ok, programmeId: null }, now));
  assert.ok(appointmentProblem({ ...ok, courseId: "c" }, now));
  assert.ok(appointmentProblem({ ...ok, validTo: d("2026-10-01") }, now));
  assert.ok(appointmentProblem({ ...ok, validTo: d("2030-01-01") }, now));
  assert.match(
    overlapProblem([appt()], {
      programmeId: "p1",
      validFrom: d("2027-01-01"),
      validTo: d("2027-06-01"),
    })!,
    /already has/,
  );
  assert.equal(
    overlapProblem([appt({ status: "revoked" })], {
      programmeId: "p1",
      validFrom: d("2027-01-01"),
      validTo: d("2027-06-01"),
    }),
    null,
  );
  assert.equal(
    overlapProblem([appt()], {
      programmeId: "p9",
      validFrom: d("2027-01-01"),
      validTo: d("2027-06-01"),
    }),
    null,
  );
});

test("accepting needs a conflict answer and confidentiality; a conflict needs a reason", () => {
  assert.ok(responseProblem({}));
  assert.ok(responseProblem({ conflictOfInterest: false }));
  assert.equal(responseProblem({ conflictOfInterest: false, confidentialityAccepted: true }), null);
  assert.ok(responseProblem({ conflictOfInterest: true, conflictNote: "x" }));
  assert.equal(
    responseProblem({ conflictOfInterest: true, conflictNote: "I supervised these students" }),
    null,
  );
});

test("feedback and outcomes: changes need a reason, an outcome is recorded once by its author", () => {
  assert.ok(feedbackProblem({ comments: "x" }));
  assert.ok(feedbackProblem({ comments: "bad paper", outcome: "changes_requested" }));
  assert.equal(
    feedbackProblem({ comments: "Question 3 marks do not add up", outcome: "changes_requested" }),
    null,
  );
  assert.ok(feedbackProblem({ comments: "good paper", outcome: "maybe" }));
  assert.match(outcomeProblem({ outcome: "pending", examinerId: "e" }, "z")!, /Only the examiner/);
  assert.match(outcomeProblem({ outcome: "approved", examinerId: "e" }, "e")!, /already recorded/);
  assert.equal(outcomeProblem({ outcome: "pending", examinerId: "e" }, "e"), null);
});

import {
  cancelProblem,
  decisionProblem,
  requestProblem,
} from "../src/lib/enrolment-approval-rules.js";
import { gapReport, gapsFor, sourceProblem } from "../src/lib/compliance-mapping-rules.js";

test("enrolment requests: one pending per unit, rejection needs a reason, decided once", () => {
  assert.equal(requestProblem({ semester: "2026/1" }, 0), null);
  assert.ok(requestProblem({ semester: "?" }, 0));
  assert.match(requestProblem({ semester: "2026/1" }, 1)!, /pending request/);
  const r = { status: "pending", studentId: "s" };
  assert.equal(decisionProblem(r, { id: "a", role: "REGISTRAR" }, "approve"), null);
  assert.match(decisionProblem(r, { id: "a", role: "REGISTRAR" }, "reject", "no")!, /why/);
  assert.match(decisionProblem(r, { id: "a", role: "STUDENT" }, "approve")!, /Only the registrar/);
  assert.match(
    decisionProblem({ ...r, status: "approved" }, { id: "a", role: "REGISTRAR" }, "approve")!,
    /already approved/,
  );
  assert.equal(
    cancelProblem({ status: "pending", requestedById: "s" }, { id: "s", role: "STUDENT" }),
    null,
  );
  assert.match(
    cancelProblem({ status: "pending", requestedById: "s" }, { id: "x", role: "STUDENT" })!,
    /Only the person/,
  );
});

test("compliance gaps: unmet, unevidenced, unmapped, overdue and unsourced requirements are flagged worst first", () => {
  const base = {
    id: "1",
    regulator: "TVETA",
    requirement: "r",
    mandatory: true,
    status: "met",
    nextReviewDue: null,
    sourceDocument: "Act",
    evidenceCount: 1,
    mappingCount: 1,
    openActions: 0,
  };
  assert.deepEqual(gapsFor(base, now), []);
  const codes = gapsFor(
    {
      ...base,
      status: "pending",
      evidenceCount: 0,
      mappingCount: 0,
      nextReviewDue: d("2026-01-01"),
      sourceDocument: null,
    },
    now,
  ).map((g) => g.code);
  assert.deepEqual(codes, ["not_met", "no_evidence", "no_mapping", "review_overdue", "no_source"]);
  const rep = gapReport(
    [
      base,
      { ...base, id: "2", mandatory: false, evidenceCount: 0 },
      { ...base, id: "3", evidenceCount: 0, mappingCount: 0 },
    ],
    now,
  );
  assert.equal(rep.withGaps, 2);
  assert.equal(rep.rows[0].id, "3");
  assert.equal(rep.byGap.no_evidence, 2);
  assert.ok(sourceProblem({}));
  assert.ok(sourceProblem({ sourceVersion: "2" }));
  assert.equal(sourceProblem({ sourceDocument: "TVET Act", sourceVersion: "2024" }), null);
});
