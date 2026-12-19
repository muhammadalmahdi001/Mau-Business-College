import test from "node:test";
import assert from "node:assert/strict";
import {
  vacancyProblem,
  vacancyTransitionProblem,
  stageProblem,
  scoreProblem,
  averageScore,
  interviewProblem,
  candidateAddProblem,
} from "../src/lib/hr-recruitment-rules.js";
import {
  countDays,
  requestProblem,
  decisionProblem,
  balance,
  cancelProblem,
} from "../src/lib/hr-leave-rules.js";
import {
  lateBy,
  statusForClockIn,
  clockInProblem,
  correctionProblem,
  summarise,
} from "../src/lib/hr-attendance-rules.js";
import {
  goalsProblem,
  weighted,
  ratingFor,
  needsCalibration,
  reviewProblem,
} from "../src/lib/hr-appraisal-rules.js";
import {
  contractProblem,
  contractState,
  renewalProblem,
  renewalDecisionProblem,
  assignmentProblem,
  fileCompleteness,
  documentProblem,
} from "../src/lib/hr-personnel-rules.js";
import {
  completionBlockers,
  assetAssignProblem,
  assetReturnProblem,
  grievanceMoveProblem,
  assignGrievanceProblem,
  grievanceSla,
  caseNumber,
  offboardingStartProblem,
} from "../src/lib/hr-exit-rules.js";
import { evaluateGate } from "../src/lib/business-record-gate-rules.js";

const now = new Date("2027-03-10T09:00:00Z");

test("vacancies and pipeline", () => {
  assert.ok(
    vacancyProblem({
      title: "x",
      employmentType: "permanent",
      headcount: 1,
      description: "y".repeat(40),
      closesAt: null,
      now,
    }),
  );
  assert.equal(
    vacancyProblem({
      title: "Lecturer",
      employmentType: "permanent",
      headcount: 2,
      description: "y".repeat(40),
      closesAt: null,
      now,
    }),
    null,
  );
  assert.ok(vacancyTransitionProblem("open", "filled", 1, 2));
  assert.equal(vacancyTransitionProblem("open", "filled", 2, 2), null);
  assert.ok(
    candidateAddProblem({
      vacancyStatus: "draft",
      fullName: "Jane Doe",
      email: "a@b.co",
      closesAt: null,
      now,
    }),
  );
  assert.ok(
    stageProblem({
      from: "applied",
      to: "offer",
      hasInterviewScores: true,
      hiredCount: 0,
      headcount: 1,
    }),
  );
  assert.ok(
    stageProblem({
      from: "interview",
      to: "offer",
      hasInterviewScores: false,
      hiredCount: 0,
      headcount: 1,
    }),
  );
  assert.ok(
    stageProblem({
      from: "interview",
      to: "rejected",
      reason: "",
      hasInterviewScores: true,
      hiredCount: 0,
      headcount: 1,
    }),
  );
  assert.equal(
    stageProblem({
      from: "offer",
      to: "hired",
      hasInterviewScores: true,
      hiredCount: 0,
      headcount: 1,
    }),
    null,
  );
  assert.ok(
    stageProblem({
      from: "offer",
      to: "hired",
      hasInterviewScores: true,
      hiredCount: 1,
      headcount: 1,
    }),
  );
});
test("interview panels and scores", () => {
  assert.ok(
    interviewProblem({
      scheduledAt: new Date("2027-04-01"),
      panel: ["a"],
      now,
      candidateStage: "shortlisted",
    }),
  );
  assert.ok(
    interviewProblem({
      scheduledAt: new Date("2027-04-01"),
      panel: ["a", "b"],
      now,
      candidateStage: "applied",
    }),
  );
  assert.equal(
    interviewProblem({
      scheduledAt: new Date("2027-04-01"),
      panel: ["a", "b"],
      now,
      candidateStage: "shortlisted",
    }),
    null,
  );
  assert.ok(scoreProblem([{ userId: "z", score: 3 }], ["a", "b"]));
  assert.ok(scoreProblem([{ userId: "a", score: 6 }], ["a", "b"]));
  assert.equal(
    averageScore([
      { userId: "a", score: 4 },
      { userId: "b", score: 3 },
    ]),
    3.5,
  );
});
test("leave counts working days and enforces balance", () => {
  const mon = new Date("2027-03-15T00:00:00Z"),
    fri = new Date("2027-03-19T00:00:00Z"),
    nextMon = new Date("2027-03-22T00:00:00Z");
  assert.equal(countDays(mon, fri, []), 5);
  assert.equal(countDays(mon, nextMon, []), 6);
  assert.equal(countDays(mon, fri, [new Date("2027-03-17T00:00:00Z")]), 4);
  assert.equal(countDays(mon, nextMon, [], true), 8);
  const base = {
    type: "annual",
    start: mon,
    end: fri,
    days: 5,
    remaining: 3,
    reason: "",
    overlaps: false,
    now,
    selfId: "u",
  };
  assert.ok(requestProblem(base));
  assert.equal(requestProblem({ ...base, remaining: 10 }), null);
  assert.ok(requestProblem({ ...base, remaining: 10, overlaps: true }));
  assert.ok(requestProblem({ ...base, remaining: 10, coverUserId: "u" }));
  assert.ok(
    decisionProblem({ status: "pending", approve: true, deciderId: "u", requesterId: "u" }),
  );
  assert.ok(
    decisionProblem({
      status: "pending",
      approve: false,
      note: "",
      deciderId: "h",
      requesterId: "u",
    }),
  );
  assert.equal(
    balance("annual", [{ leaveType: "annual", days: 5, status: "approved", startDate: mon }], 2027)
      .remaining,
    16,
  );
  assert.ok(cancelProblem("approved", new Date("2027-03-01"), now));
});
test("attendance late rule uses Nairobi time", () => {
  assert.equal(lateBy(new Date("2027-03-10T05:00:00Z")), 0);
  assert.equal(statusForClockIn(new Date("2027-03-10T05:10:00Z")), "present");
  assert.equal(statusForClockIn(new Date("2027-03-10T05:30:00Z")), "late");
  assert.ok(
    clockInProblem({ existingClockIn: null, onLeave: true, isHoliday: false, isWeekend: false }),
  );
  assert.ok(
    correctionProblem({
      status: "absent",
      clockIn: now,
      clockOut: null,
      reason: "valid reason",
      day: new Date("2027-03-01"),
      now,
    }),
  );
  assert.equal(
    summarise(
      [
        { userId: "a", status: "present", clockIn: null, clockOut: null },
        { userId: "a", status: "late", clockIn: null, clockOut: null },
      ],
      4,
    ).rate,
    50,
  );
});
test("appraisal weights, ratings and calibration", () => {
  assert.ok(
    goalsProblem([
      { title: "Teaching", weight: 50 },
      { title: "Research", weight: 40 },
    ]),
  );
  assert.equal(
    goalsProblem([
      { title: "Teaching", weight: 60 },
      { title: "Research", weight: 40 },
    ]),
    null,
  );
  const g = [
    { title: "A goal", weight: 60, selfScore: 5, managerScore: 3 },
    { title: "B goal", weight: 40, selfScore: 5, managerScore: 2 },
  ];
  assert.equal(weighted(g, "managerScore"), 2.6);
  assert.equal(ratingFor(2.6), "Meets expectations");
  assert.equal(needsCalibration(g), true);
  assert.ok(reviewProblem(g, "long enough manager comment", "u", "u"));
});
test("contracts, renewals, assignments, files", () => {
  const s = new Date("2027-01-01"),
    e = new Date("2027-12-31");
  assert.ok(
    contractProblem({ type: "fixed_term", start: s, end: null, noticeDays: 30, hasActive: false }),
  );
  assert.ok(
    contractProblem({ type: "permanent", start: s, end: e, noticeDays: 30, hasActive: false }),
  );
  assert.ok(
    contractProblem({
      type: "probation",
      start: s,
      end: new Date("2027-09-01"),
      noticeDays: 7,
      hasActive: false,
    }),
  );
  assert.ok(
    contractProblem({ type: "fixed_term", start: s, end: e, noticeDays: 30, hasActive: true }),
  );
  assert.equal(
    contractProblem({ type: "fixed_term", start: s, end: e, noticeDays: 30, hasActive: false }),
    null,
  );
  assert.equal(
    contractState({ status: "active", endDate: new Date("2027-04-01") }, now).state,
    "expiring",
  );
  assert.equal(
    contractState({ status: "active", endDate: new Date("2027-01-01") }, now).state,
    "expired",
  );
  assert.ok(
    renewalProblem({
      contractStatus: "active",
      endDate: e,
      proposedEnd: new Date("2027-06-01"),
      recommendation: "Good performance",
      openRenewal: false,
      now,
      contractType: "fixed_term",
    }),
  );
  assert.ok(
    renewalDecisionProblem({ status: "proposed", approve: true, deciderId: "a", proposerId: "a" }),
  );
  assert.ok(
    assignmentProblem({
      position: "Lecturer",
      start: s,
      end: null,
      overlappingPrimary: true,
      isPrimary: true,
      sameDept: false,
    }),
  );
  assert.deepEqual(fileCompleteness(["identity"]).missing, ["academic", "contract"]);
  assert.ok(
    documentProblem({
      category: "identity",
      title: "ID",
      fileUrl: "ftp://x",
      expiresAt: null,
      now,
    }),
  );
});
test("offboarding, assets, grievances", () => {
  assert.equal(
    completionBlockers({
      unreturnedAssets: 2,
      lostAssets: 0,
      activeContract: true,
      exitInterviewDone: false,
      reason: "resignation",
    }).length,
    3,
  );
  assert.equal(
    completionBlockers({
      unreturnedAssets: 0,
      lostAssets: 0,
      activeContract: false,
      exitInterviewDone: false,
      reason: "termination",
    }).length,
    0,
  );
  assert.ok(
    offboardingStartProblem({
      reason: "resignation",
      lastDay: new Date("2027-04-01"),
      now,
      alreadyOpen: false,
      actorId: "a",
      subjectId: "a",
    }),
  );
  assert.ok(assetAssignProblem({ name: "Laptop", tag: "A!", tagInUse: false }));
  assert.ok(assetReturnProblem({ condition: "damaged", note: "", alreadyReturned: false }));
  assert.ok(
    grievanceMoveProblem({
      from: "received",
      to: "resolved",
      note: "a long enough note",
      assigneeId: null,
      actorId: "h",
      raiserId: "r",
      againstId: null,
    }),
  );
  assert.ok(
    grievanceMoveProblem({
      from: "investigating",
      to: "resolved",
      note: "a long enough note",
      assigneeId: "h",
      actorId: "r",
      raiserId: "r",
      againstId: null,
    }),
  );
  assert.ok(assignGrievanceProblem("x", "r", "x"));
  assert.equal(grievanceSla("received", new Date("2027-03-01"), null, now).late, true);
  assert.equal(caseNumber(2027, 7), "GRV-2027-0007");
});
test("record gate: role, owner read, no owner write", () => {
  assert.equal(
    evaluateGate({ domain: "hr_personnel", role: "LIBRARIAN", actorId: "u", subjectUserId: "u" })
      .allowed,
    true,
  );
  assert.equal(
    evaluateGate({
      domain: "hr_personnel",
      role: "LIBRARIAN",
      actorId: "u",
      subjectUserId: "u",
      write: true,
    }).allowed,
    false,
  );
  assert.equal(
    evaluateGate({ domain: "hr_personnel", role: "LIBRARIAN", actorId: "u", subjectUserId: "v" })
      .allowed,
    false,
  );
  assert.equal(
    evaluateGate({ domain: "hr_grievance", role: "HR_OFFICER", actorId: "u" }).allowed,
    true,
  );
  assert.equal(
    evaluateGate({ domain: "board_papers", role: "TRAINER", actorId: "u" }).allowed,
    false,
  );
});
