import test from "node:test";
import assert from "node:assert/strict";
import {
  applicableStages,
  firstApplicableOrder,
  nextApplicableOrder,
  validateBands,
  stageApplies,
} from "../src/lib/wf-threshold-rules.js";
import {
  canDecide,
  missingEvidence,
  selfApprovalViolation,
  separationViolation,
  currentCycleActions,
} from "../src/lib/wf-engine-guard-rules.js";
import { hashAction, verifyChain, type HistoryRow } from "../src/lib/wf-history-rules.js";
import {
  dueAtFor,
  escalationLevelDue,
  isOverdue,
  isDueSoon,
} from "../src/lib/wf-deadline-rules.js";
import { validateDelegation, isActiveDelegation } from "../src/lib/wf-delegation-rules.js";
import {
  statusAfterReject,
  resubmitProblem,
  cancelProblem,
  reverseProblem,
} from "../src/lib/wf-resubmission-rules.js";
import { diffStages } from "../src/lib/wf-versioning-rules.js";

const none = { disabledStageOrders: [] as number[] };
const stages = [
  { order: 1, name: "HOD", approverRole: "DEPARTMENT_HEAD", minAmount: null, maxAmount: null },
  {
    order: 2,
    name: "Deputy",
    approverRole: "DEPUTY_PRINCIPAL",
    minAmount: 50_000,
    maxAmount: null,
  },
  { order: 3, name: "Principal", approverRole: "PRINCIPAL", minAmount: 500_000, maxAmount: null },
];

test("thresholds: a small amount skips the senior stages", () => {
  assert.deepEqual(
    applicableStages(stages, none, 10_000).map((s) => s.order),
    [1],
  );
  assert.deepEqual(
    applicableStages(stages, none, 50_000).map((s) => s.order),
    [1, 2],
  );
  assert.deepEqual(
    applicableStages(stages, none, 750_000).map((s) => s.order),
    [1, 2, 3],
  );
  assert.equal(firstApplicableOrder(stages, none, 10_000), 1);
  assert.equal(nextApplicableOrder(stages, none, 10_000, 1), null);
  assert.equal(nextApplicableOrder(stages, none, 600_000, 1), 2);
});
test("thresholds: no amount means every stage applies; disabled stages stay skipped", () => {
  assert.equal(applicableStages(stages, none, null).length, 3);
  assert.deepEqual(
    applicableStages(stages, { disabledStageOrders: [2] }, 600_000).map((s) => s.order),
    [1, 3],
  );
  assert.equal(
    stageApplies({ order: 1, name: "x", approverRole: "A", maxAmount: 100 }, 101),
    false,
  );
});
test("bands: gaps, reversed bands and duplicates are reported", () => {
  assert.equal(validateBands(stages).filter((i) => i.severity === "error").length, 0);
  const gap = [
    { order: 1, name: "Low", approverRole: "A", minAmount: 0, maxAmount: 1000 },
    { order: 2, name: "High", approverRole: "B", minAmount: 5000, maxAmount: null },
  ];
  assert.match(validateBands(gap)[0].message, /No stage approves/);
  assert.match(
    validateBands([{ order: 1, name: "Bad", approverRole: "A", minAmount: 9, maxAmount: 3 }])[0]
      .message,
    /higher than/,
  );
  const dup = [
    { order: 1, name: "One", approverRole: "A", minAmount: 0, maxAmount: 100 },
    { order: 2, name: "Two", approverRole: "A", minAmount: 50, maxAmount: 200 },
    { order: 3, name: "Rest", approverRole: "B", minAmount: 201, maxAmount: null },
  ];
  assert.ok(validateBands(dup).some((i) => i.severity === "warning"));
});

const stage = { order: 2, name: "Deputy", approverRole: "DEPUTY_PRINCIPAL" };
test("permission: role, named approver, delegate, escalation and super admin", () => {
  const base = {
    stage,
    namedApproverIds: [] as string[],
    delegators: [],
    escalatedRoles: [] as string[],
  };
  assert.equal(canDecide({ ...base, actor: { id: "u1", role: "DEPUTY_PRINCIPAL" } }).allowed, true);
  assert.equal(canDecide({ ...base, actor: { id: "u1", role: "TRAINER" } }).allowed, false);
  assert.equal(canDecide({ ...base, actor: { id: "u1", role: "SUPER_ADMIN" } }).allowed, true);
  const named = { ...base, namedApproverIds: ["boss"] };
  assert.equal(canDecide({ ...named, actor: { id: "boss", role: "TRAINER" } }).allowed, true);
  assert.equal(
    canDecide({ ...named, actor: { id: "x", role: "DEPUTY_PRINCIPAL" } }).allowed,
    false,
    "role alone is not enough once approvers are named",
  );
  assert.equal(
    canDecide({ ...named, actor: { id: "x", role: "SUPER_ADMIN" } }).allowed,
    false,
    "no super admin override on named stages",
  );
  const del = canDecide({
    ...named,
    actor: { id: "x", role: "TRAINER" },
    delegators: [{ fromUserId: "boss", fromRole: "PRINCIPAL" }],
  });
  assert.deepEqual(del, { allowed: true, via: "delegate", onBehalfOfId: "boss" });
  const roleDel = canDecide({
    ...base,
    actor: { id: "x", role: "TRAINER" },
    delegators: [{ fromUserId: "dp", fromRole: "DEPUTY_PRINCIPAL" }],
  });
  assert.equal(roleDel.allowed && roleDel.via, "delegate");
  assert.equal(
    canDecide({ ...base, actor: { id: "x", role: "REGISTRAR" }, escalatedRoles: ["REGISTRAR"] })
      .allowed,
    true,
  );
});
test("self approval is blocked for everyone, including delegates acting for the starter", () => {
  assert.ok(selfApprovalViolation({ actorId: "a", startedById: "a", action: "approve" }));
  assert.ok(
    selfApprovalViolation({ actorId: "b", onBehalfOfId: "a", startedById: "a", action: "reject" }),
  );
  assert.equal(selfApprovalViolation({ actorId: "a", startedById: "a", action: "comment" }), null);
  assert.equal(selfApprovalViolation({ actorId: "b", startedById: "a", action: "approve" }), null);
});
test("separation of duties: same person cannot approve two stages in one cycle", () => {
  const acts = [
    { stageOrder: 1, action: "approve", actedById: "p1" },
    { stageOrder: 1, action: "comment", actedById: "p2" },
  ];
  assert.ok(separationViolation({ actorId: "p1", stage, actions: acts }));
  assert.equal(
    separationViolation({ actorId: "p2", stage, actions: acts }),
    null,
    "a comment is not a decision",
  );
  assert.equal(
    separationViolation({
      actorId: "p1",
      stage: { ...stage, requireDistinctActor: false },
      actions: acts,
    }),
    null,
  );
  assert.ok(
    separationViolation({ actorId: "p9", onBehalfOfId: "p1", stage, actions: acts }),
    "delegate for p1 is p1",
  );
  const resub = [...acts, { stageOrder: 1, action: "resubmit", actedById: "s" }];
  assert.equal(
    separationViolation({ actorId: "p1", stage, actions: resub }),
    null,
    "a resubmission starts a new cycle",
  );
  assert.equal(currentCycleActions([{ action: "start" }, { action: "approve" }]).length, 1);
});
test("evidence: required items need a live attachment", () => {
  const s = {
    order: 1,
    name: "S",
    approverRole: "A",
    requiredEvidence: [
      { label: "Budget", required: true },
      { label: "Quote", required: false },
    ],
  };
  assert.deepEqual(missingEvidence(s, []), ["Budget"]);
  assert.deepEqual(missingEvidence(s, [{ stageOrder: 1, label: "budget" }]), []);
  assert.deepEqual(
    missingEvidence(s, [{ stageOrder: 1, label: "Budget", supersededAt: new Date() }]),
    ["Budget"],
  );
  assert.deepEqual(missingEvidence(s, [{ stageOrder: 2, label: "Budget" }]), ["Budget"]);
});

function chain(n: number): HistoryRow[] {
  const rows: HistoryRow[] = [];
  let prev: string | null = null;
  for (let i = 1; i <= n; i++) {
    const base = {
      seq: i,
      instanceId: "i1",
      stageOrder: 1,
      action: i === 1 ? "start" : "approve",
      actedById: `u${i}`,
      comment: i === 2 ? "ok" : null,
      actedAt: new Date(2027, 0, i),
      onBehalfOfId: null,
    };
    const hash = hashAction(base, prev);
    rows.push({ ...base, hash, prevHash: prev });
    prev = hash;
  }
  return rows;
}
test("history chain: intact, tampered, missing row, legacy rows", () => {
  const rows = chain(4);
  assert.equal(verifyChain(rows).ok, true);
  const edited = rows.map((r) => (r.seq === 2 ? { ...r, comment: "changed" } : r));
  const bad = verifyChain(edited);
  assert.equal(bad.ok, false);
  assert.equal(bad.brokenAtSeq, 2);
  const missing = verifyChain(rows.filter((r) => r.seq !== 3));
  assert.equal(missing.ok, false);
  const legacy: HistoryRow[] = [
    {
      seq: 0,
      instanceId: "i1",
      stageOrder: 1,
      action: "approve",
      actedById: "o",
      comment: null,
      actedAt: new Date(2020, 0, 1),
      onBehalfOfId: null,
      hash: null,
      prevHash: null,
    },
    ...rows,
  ];
  const rep = verifyChain(legacy);
  assert.equal(rep.ok, true);
  assert.equal(rep.legacy, 1);
});

test("deadlines and escalation levels", () => {
  const t0 = new Date("2027-01-01T08:00:00Z");
  assert.equal(dueAtFor(t0, null), null);
  const due = dueAtFor(t0, 24)!;
  assert.equal(due.toISOString(), "2027-01-02T08:00:00.000Z");
  assert.equal(isOverdue(due, new Date("2027-01-02T09:00:00Z")), true);
  assert.equal(isDueSoon(due, new Date("2027-01-02T00:00:00Z")), true);
  assert.equal(escalationLevelDue(t0, 24, new Date("2027-01-01T20:00:00Z"), 0), null);
  assert.equal(escalationLevelDue(t0, 24, new Date("2027-01-02T09:00:00Z"), 0), 1);
  assert.equal(escalationLevelDue(t0, 24, new Date("2027-01-02T09:00:00Z"), 1), null, "idempotent");
  assert.equal(
    escalationLevelDue(t0, 24, new Date("2027-02-01T09:00:00Z"), 1),
    3,
    "capped at level 3",
  );
  assert.equal(escalationLevelDue(t0, null, new Date("2027-02-01T09:00:00Z"), 0), null);
});

test("delegation validation", () => {
  const now = new Date("2027-01-01T00:00:00Z");
  const ok = {
    fromUserId: "a",
    toUserId: "b",
    startsAt: new Date("2027-01-02T00:00:00Z"),
    endsAt: new Date("2027-01-10T00:00:00Z"),
    now,
    toHasDelegatedAway: false,
    fromIsActingDelegate: false,
  };
  assert.equal(validateDelegation(ok), null);
  assert.ok(validateDelegation({ ...ok, toUserId: "a" }));
  assert.ok(
    validateDelegation({
      ...ok,
      endsAt: new Date("2027-01-01T12:00:00Z"),
      startsAt: new Date("2027-01-01T13:00:00Z"),
    }),
  );
  assert.ok(
    validateDelegation({ ...ok, endsAt: new Date("2027-06-10T00:00:00Z") }),
    "longer than 90 days",
  );
  assert.ok(validateDelegation({ ...ok, toHasDelegatedAway: true }));
  assert.ok(validateDelegation({ ...ok, fromIsActingDelegate: true }));
  const d = { fromUserId: "a", toUserId: "b", startsAt: ok.startsAt, endsAt: ok.endsAt };
  assert.equal(isActiveDelegation(d, new Date("2027-01-05T00:00:00Z")), true);
  assert.equal(
    isActiveDelegation({ ...d, revokedAt: now }, new Date("2027-01-05T00:00:00Z")),
    false,
  );
  assert.equal(isActiveDelegation(d, new Date("2027-01-11T00:00:00Z")), false);
});

test("resubmission, cancellation and reversal rules", () => {
  assert.equal(statusAfterReject(true), "returned");
  assert.equal(statusAfterReject(undefined), "returned");
  assert.equal(statusAfterReject(false), "rejected");
  const r = {
    status: "returned",
    actorId: "s",
    startedById: "s",
    resubmitCount: 0,
    note: "Fixed the budget",
  };
  assert.equal(resubmitProblem(r), null);
  assert.ok(resubmitProblem({ ...r, actorId: "x" }));
  assert.ok(resubmitProblem({ ...r, status: "in_progress" }));
  assert.ok(resubmitProblem({ ...r, note: "x" }));
  assert.ok(resubmitProblem({ ...r, resubmitCount: 5 }));
  const admins = ["PRINCIPAL", "SUPER_ADMIN"];
  const c = {
    status: "in_progress",
    actorId: "s",
    actorRole: "TRAINER",
    startedById: "s",
    approvedStages: 0,
    reason: "No longer needed",
    adminRoles: admins,
  };
  assert.equal(cancelProblem(c), null);
  assert.ok(cancelProblem({ ...c, approvedStages: 1 }), "starter cannot cancel after an approval");
  assert.equal(
    cancelProblem({ ...c, approvedStages: 1, actorRole: "PRINCIPAL", actorId: "p" }),
    null,
  );
  assert.ok(cancelProblem({ ...c, actorId: "other" }));
  assert.ok(cancelProblem({ ...c, status: "approved" }));
  assert.ok(cancelProblem({ ...c, reason: "no" }));
  const v = {
    status: "approved",
    actorRole: "PRINCIPAL",
    reason: "Approved on wrong figures",
    adminRoles: admins,
  };
  assert.equal(reverseProblem(v), null);
  assert.ok(reverseProblem({ ...v, status: "in_progress" }));
  assert.ok(reverseProblem({ ...v, status: "reversed" }));
  assert.ok(reverseProblem({ ...v, actorRole: "REGISTRAR" }));
  assert.ok(reverseProblem({ ...v, reason: "short" }));
});

test("version diff reports added, removed and changed stages", () => {
  const a = [
    { order: 1, name: "HOD", approverRole: "DEPARTMENT_HEAD" },
    { order: 2, name: "Principal", approverRole: "PRINCIPAL", minAmount: 100 },
  ];
  const b = [
    { order: 1, name: "HOD", approverRole: "DEPARTMENT_HEAD", dueInHours: 48 },
    { order: 2, name: "Principal", approverRole: "PRINCIPAL", minAmount: 100 },
    { order: 3, name: "Board", approverRole: "BOARD_MEMBER" },
  ];
  const d = diffStages(a, b);
  assert.deepEqual(
    d.map((x) => [x.order, x.kind]),
    [
      [1, "changed"],
      [3, "added"],
    ],
  );
  assert.equal(d[0].fields[0].field, "dueInHours");
  assert.deepEqual(diffStages(a, a), []);
  assert.deepEqual(
    diffStages(b, a).map((x) => x.kind),
    ["changed", "removed"],
  );
});
