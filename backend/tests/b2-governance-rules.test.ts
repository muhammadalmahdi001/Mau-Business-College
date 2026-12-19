import test from "node:test";
import assert from "node:assert/strict";
import { hasCapability, grantProblem, matrixRows } from "../src/lib/capability-matrix-rules.js";
import {
  objectiveProblem,
  updateProblem,
  expectedProgress,
  lagging,
  rollup,
} from "../src/lib/gov-strategy-rules.js";
import {
  itemProblem,
  publishProblem,
  coiProblem,
  coiReviewProblem,
  committeeProblem,
  memberProblem,
  quorum,
  attendanceProblem,
  repeatedAbsence,
  canOpenPack,
} from "../src/lib/gov-board-rules.js";
import { requestProblem, approveProblem, state } from "../src/lib/gov-security-exception-rules.js";

const now = new Date("2027-03-10T09:00:00Z");

test("capability matrix differentiates Principal and Deputy, and grants override defaults", () => {
  assert.equal(hasCapability("PRINCIPAL", "board.pack.publish", []), true);
  assert.equal(hasCapability("DEPUTY_PRINCIPAL", "board.pack.publish", []), false);
  assert.equal(hasCapability("DEPUTY_PRINCIPAL", "hr.renewal.approve", []), true);
  assert.equal(hasCapability("SUPER_ADMIN", "anything", []), true);
  assert.equal(hasCapability("HR_OFFICER", "hr.renewal.approve", []), false);
  const g = [
    {
      role: "DEPUTY_PRINCIPAL",
      capability: "board.pack.publish",
      granted: true,
      createdAt: new Date("2027-01-01"),
    },
  ];
  assert.equal(hasCapability("DEPUTY_PRINCIPAL", "board.pack.publish", g), true);
  const g2 = [
    ...g,
    {
      role: "DEPUTY_PRINCIPAL",
      capability: "board.pack.publish",
      granted: false,
      createdAt: new Date("2027-02-01"),
    },
  ];
  assert.equal(hasCapability("DEPUTY_PRINCIPAL", "board.pack.publish", g2), false);
  assert.ok(matrixRows([]).some((r) => r.differs));
  assert.ok(
    grantProblem({
      role: "PRINCIPAL",
      key: "board.pack.publish",
      reason: "long enough reason",
      actorRole: "PRINCIPAL",
      granted: false,
    }),
  );
  assert.ok(
    grantProblem({
      role: "DEPUTY_PRINCIPAL",
      key: "board.pack.publish",
      reason: "long enough reason",
      actorRole: "DEPUTY_PRINCIPAL",
      granted: true,
    }),
  );
  assert.equal(
    grantProblem({
      role: "DEPUTY_PRINCIPAL",
      key: "board.pack.publish",
      reason: "long enough reason",
      actorRole: "PRINCIPAL",
      granted: true,
    }),
    null,
  );
});
test("strategic objectives", () => {
  assert.ok(
    objectiveProblem({
      title: "Grow",
      description: "x".repeat(40),
      perspective: "academic",
      start: new Date("2027-01-01"),
      target: new Date("2027-12-31"),
      now,
    }),
  );
  assert.equal(
    objectiveProblem({
      title: "Grow enrolment",
      description: "x".repeat(40),
      perspective: "learner",
      start: new Date("2027-01-01"),
      target: new Date("2027-12-31"),
      now,
    }),
    null,
  );
  assert.ok(
    updateProblem({
      currentStatus: "on_track",
      currentProgress: 50,
      progress: 40,
      status: "on_track",
      note: "short note",
    }),
  );
  assert.ok(
    updateProblem({
      currentStatus: "on_track",
      currentProgress: 50,
      progress: 60,
      status: "achieved",
      note: "done and dusted",
    }),
  );
  assert.ok(
    updateProblem({
      currentStatus: "achieved",
      currentProgress: 100,
      progress: 100,
      status: "achieved",
      note: "again again",
    }),
  );
  assert.equal(
    expectedProgress(new Date("2027-01-01"), new Date("2027-01-11"), new Date("2027-01-06")),
    50,
  );
  assert.equal(
    lagging(10, "on_track", new Date("2027-01-01"), new Date("2027-01-11"), new Date("2027-01-06")),
    true,
  );
  assert.equal(
    rollup([
      { status: "achieved", progress: 100 },
      { status: "at_risk", progress: 20 },
    ]).averageProgress,
    60,
  );
});
test("board packs, COI, committees, attendance", () => {
  assert.ok(
    itemProblem({ kind: "paper", title: "Finance", fileUrl: "/x.pdf", packStatus: "published" }),
  );
  assert.ok(
    publishProblem({
      status: "draft",
      kinds: ["paper", "report"],
      meetingInPast: false,
      unresolvedCoi: 0,
    }),
  );
  assert.ok(
    publishProblem({ status: "draft", kinds: ["agenda"], meetingInPast: false, unresolvedCoi: 0 }),
  );
  assert.ok(
    publishProblem({
      status: "draft",
      kinds: ["agenda", "paper"],
      meetingInPast: false,
      unresolvedCoi: 2,
    }),
  );
  assert.equal(
    publishProblem({
      status: "draft",
      kinds: ["agenda", "paper"],
      meetingInPast: false,
      unresolvedCoi: 0,
    }),
    null,
  );
  assert.equal(canOpenPack("draft", "BOARD_MEMBER", true), false);
  assert.equal(canOpenPack("published", "BOARD_MEMBER", true), true);
  assert.ok(
    coiProblem({
      scope: "annual",
      hasInterest: true,
      entityName: "",
      nature: "",
      alreadyThisYear: false,
    }),
  );
  assert.ok(coiProblem({ scope: "annual", hasInterest: false, alreadyThisYear: true }));
  assert.ok(
    coiReviewProblem({
      status: "declared",
      plan: "x".repeat(12),
      reviewerId: "a",
      declarerId: "a",
      cleared: false,
    }),
  );
  assert.ok(
    coiReviewProblem({
      status: "declared",
      plan: "",
      reviewerId: "b",
      declarerId: "a",
      cleared: false,
    }),
  );
  assert.ok(
    committeeProblem({
      name: "Audit",
      purpose: "x".repeat(25),
      responsibilities: [],
      quorumPercent: 50,
    }),
  );
  assert.ok(
    memberProblem({
      role: "chair",
      start: new Date("2027-01-01"),
      end: null,
      alreadyMember: false,
      chairExists: true,
      secretaryExists: false,
    }),
  );
  assert.deepEqual(quorum(7, 4, 50), { needed: 4, present: 4, met: true });
  assert.equal(quorum(7, 3, 50).met, false);
  assert.ok(
    attendanceProblem({
      meetingStatus: "held",
      entries: [{ userId: "x", status: "present" }],
      memberIds: ["a"],
    }),
  );
  assert.deepEqual(
    repeatedAbsence([
      [{ userId: "a", status: "absent" }],
      [{ userId: "a", status: "absent" }],
      [{ userId: "a", status: "absent" }],
    ]),
    ["a"],
  );
  assert.deepEqual(
    repeatedAbsence([
      [{ userId: "a", status: "absent" }],
      [{ userId: "a", status: "present" }],
      [{ userId: "a", status: "absent" }],
    ]),
    [],
  );
});
test("security exceptions are time boxed by risk", () => {
  assert.ok(
    requestProblem({
      title: "Short",
      control: "MFA",
      risk: "high",
      justification: "x".repeat(40),
      compensating: "y".repeat(25),
    }),
  );
  const base = {
    status: "requested",
    approverId: "b",
    requesterId: "a",
    risk: "critical",
    expiresAt: new Date("2027-04-30"),
    now,
    note: "approved with conditions",
  };
  assert.ok(approveProblem(base));
  assert.equal(approveProblem({ ...base, expiresAt: new Date("2027-04-01") }), null);
  assert.ok(approveProblem({ ...base, approverId: "a", expiresAt: new Date("2027-04-01") }));
  assert.equal(approveProblem({ ...base, risk: "low", expiresAt: new Date("2027-12-01") }), null);
  assert.equal(
    state({ status: "approved", expiresAt: new Date("2027-03-15") }, now).label,
    "expiring",
  );
  assert.equal(
    state({ status: "approved", expiresAt: new Date("2027-03-01") }, now).label,
    "expired",
  );
});
