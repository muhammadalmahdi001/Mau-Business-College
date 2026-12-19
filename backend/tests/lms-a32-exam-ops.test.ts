import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/exam-ops-rules.ts";
const now = new Date("2026-10-27T10:00:00Z");
const day = (n: number) => new Date(now.getTime() + n * 86_400_000);
const P = R.DEFAULT_EXAM_POLICY;

test("EXM018: incident reports", () => {
  const ok = {
    category: "malpractice",
    severity: "high",
    description: "Candidate found with notes in the room",
  };
  assert.equal(R.incidentProblem(ok, now), null);
  assert.match(R.incidentProblem({ ...ok, category: "x" }, now)!, /kind of incident/);
  assert.match(R.incidentProblem({ ...ok, severity: "x" }, now)!, /how serious/);
  assert.match(R.incidentProblem({ ...ok, description: "short" }, now)!, /Describe/);
  assert.match(R.incidentProblem({ ...ok, occurredAt: day(2) }, now)!, /future/);
  assert.equal(R.needsEscalation("low", "malpractice"), true);
  assert.equal(R.needsEscalation("low", "illness"), false);
  assert.equal(R.needsEscalation("critical", "other"), true);
});
test("EXM038: investigation records and closing", () => {
  assert.match(R.entryProblem("note", "text here", "resolved")!, /closed/);
  assert.match(R.entryProblem("gossip", "text here", "open")!, /kind of record/);
  assert.match(R.entryProblem("note", "x", "open")!, /Write/);
  assert.equal(R.entryProblem("evidence", "CCTV clip 14:20", "investigating"), null);
  assert.match(R.closeIncidentProblem([], "done")!, /finding/);
  assert.match(R.closeIncidentProblem([{ kind: "finding" }], "done")!, /outcome/);
  assert.match(
    R.closeIncidentProblem([{ kind: "finding" }, { kind: "outcome" }], " ")!,
    /resolution/,
  );
  assert.equal(
    R.closeIncidentProblem([{ kind: "finding" }, { kind: "outcome" }], "Warning issued"),
    null,
  );
});
test("EXM045: policy is clamped and defaulted", () => {
  assert.deepEqual(R.normaliseExamPolicy(null), P);
  const n = R.normaliseExamPolicy({
    maxExtraMinutes: 9999,
    maxCopies: 0,
    bankGrantsRequired: true,
    secondApproverForTime: "no",
  });
  assert.equal(n.maxExtraMinutes, 480);
  assert.equal(n.maxCopies, 1);
  assert.equal(n.bankGrantsRequired, true);
  assert.equal(n.secondApproverForTime, true);
});
test("EXM023: extra time requests and decisions", () => {
  assert.match(R.timeRequestProblem({ minutes: 2, reason: "long enough reason" }, P)!, /5 minutes/);
  assert.match(
    R.timeRequestProblem({ minutes: 500, reason: "long enough reason" }, P)!,
    /capped at 120/,
  );
  assert.match(R.timeRequestProblem({ minutes: 30, reason: "short" }, P)!, /reason/);
  assert.equal(
    R.timeRequestProblem({ minutes: 30, reason: "Documented reading difficulty" }, P),
    null,
  );
  assert.match(
    R.timeDecisionProblem({ status: "pending", requestedById: "a" }, "a", true, null, P)!,
    /different person/,
  );
  assert.equal(
    R.timeDecisionProblem({ status: "pending", requestedById: "a" }, "a", true, null, {
      ...P,
      secondApproverForTime: false,
    }),
    null,
  );
  assert.match(
    R.timeDecisionProblem({ status: "pending", requestedById: "a" }, "b", false, "", P)!,
    /why/,
  );
  assert.match(
    R.timeDecisionProblem({ status: "approved", requestedById: "a" }, "b", true, null, P)!,
    /already/,
  );
});
test("EXM025: paper access by level and release time", () => {
  const base = { releaseAt: null, now, isCandidate: false };
  assert.equal(R.contentAccess({ ...base, level: "staff_only", role: "STUDENT" }).allowed, false);
  assert.equal(R.contentAccess({ ...base, level: "staff_only", role: "TRAINER" }).allowed, true);
  assert.equal(
    R.contentAccess({ ...base, level: "invigilators", role: "EXTERNAL_EXAMINER" }).allowed,
    true,
  );
  assert.equal(R.contentAccess({ ...base, level: "invigilators", role: "STUDENT" }).allowed, false);
  const early = R.contentAccess({
    level: "open_to_candidates",
    role: "STUDENT",
    isCandidate: true,
    releaseAt: day(1),
    now,
  });
  assert.equal(early.allowed, false);
  assert.match(early.message!, /opens on 2026-10-28/);
  assert.equal(
    R.contentAccess({
      level: "open_to_candidates",
      role: "STUDENT",
      isCandidate: true,
      releaseAt: day(-1),
      now,
    }).allowed,
    true,
  );
  assert.equal(
    R.contentAccess({
      level: "open_to_candidates",
      role: "TRAINER",
      isCandidate: false,
      releaseAt: day(1),
      now,
    }).allowed,
    true,
  );
  assert.match(R.restrictionProblem("secret")!, /who may open/);
});
test("EXM032: withholding results", () => {
  assert.match(R.withholdProblem({ reasonCode: "x" })!, /reason/);
  assert.match(R.withholdProblem({ reasonCode: "other" })!, /what the reason/);
  assert.equal(R.withholdProblem({ reasonCode: "fees" }), null);
  assert.deepEqual(R.isWithheld([{ status: "lifted", reasonCode: "fees" }]), {
    withheld: false,
    reasonCode: null,
  });
  assert.deepEqual(R.isWithheld([{ status: "active", reasonCode: "fees" }]), {
    withheld: true,
    reasonCode: "fees",
  });
  assert.match(R.withheldMessage("fees"), /fee balance/);
  assert.match(R.withheldMessage("documents"), /examinations office/);
});
test("EXM041: export and print control", () => {
  assert.match(
    R.exportRequestProblem({ kind: "fax", copies: 1, reason: "valid reason" }, P)!,
    /print or export/,
  );
  assert.match(
    R.exportRequestProblem({ kind: "print", copies: 9, reason: "valid reason" }, P)!,
    /At most 3/,
  );
  assert.equal(
    R.exportRequestProblem({ kind: "print", copies: 2, reason: "Sitting hall A" }, P),
    null,
  );
  const r = { status: "approved", requestedById: "a", usedAt: null };
  assert.equal(R.exportUseProblem(r, "a", P), null);
  assert.match(R.exportUseProblem(r, "b", P)!, /someone else/);
  assert.match(R.exportUseProblem({ ...r, status: "requested" }, "a", P)!, /not been approved/);
  assert.match(R.exportUseProblem({ ...r, usedAt: now }, "a", P)!, /already been used/);
  assert.equal(
    R.exportUseProblem({ ...r, status: "requested" }, "a", { ...P, exportRequiresApproval: false }),
    null,
  );
  assert.match(
    R.exportDecisionProblem({ status: "requested", requestedById: "a" }, "a", true, null)!,
    /different person/,
  );
});
test("EXM043: bank access only bites when the policy asks", () => {
  const g = [{ unitId: "u1", permission: "view", expiresAt: null, revokedAt: null }];
  const base = { grants: g, unitId: "u1", need: "view" as const, policy: P, role: "TRAINER", now };
  assert.equal(R.bankAccess(base), true);
  const strict = { ...P, bankGrantsRequired: true };
  assert.equal(R.bankAccess({ ...base, policy: strict }), true);
  assert.equal(R.bankAccess({ ...base, policy: strict, unitId: "u2" }), false);
  assert.equal(R.bankAccess({ ...base, policy: strict, need: "edit" }), false);
  assert.equal(
    R.bankAccess({ ...base, policy: strict, grants: [{ ...g[0], revokedAt: now }] }),
    false,
  );
  assert.equal(
    R.bankAccess({ ...base, policy: strict, grants: [{ ...g[0], expiresAt: day(-1) }] }),
    false,
  );
  assert.equal(
    R.bankAccess({ ...base, policy: strict, unitId: "u2", role: "EXAMINATION_OFFICER" }),
    true,
  );
  assert.match(R.bankGrantProblem({ permission: "own" })!, /view or edit/);
});
test("EXM049/050: retention and security rating", () => {
  assert.equal(R.retentionCutoff(now, 24).toISOString().slice(0, 10), "2024-10-27");
  assert.equal(R.retentionSummary({ accessLogs: 5, closedIncidents: 1 }, P, now).accessLogs, 5);
  assert.equal(
    R.securityRating({
      openCriticalIncidents: 0,
      unreviewedFlags: 0,
      deniedAccess: 0,
      unusedApprovals: 0,
      withheldResults: 4,
    }).rating,
    "good",
  );
  assert.equal(
    R.securityRating({
      openCriticalIncidents: 0,
      unreviewedFlags: 11,
      deniedAccess: 0,
      unusedApprovals: 0,
      withheldResults: 0,
    }).rating,
    "attention",
  );
  const risk = R.securityRating({
    openCriticalIncidents: 2,
    unreviewedFlags: 0,
    deniedAccess: 30,
    unusedApprovals: 1,
    withheldResults: 0,
  });
  assert.equal(risk.rating, "risk");
  assert.equal(risk.reasons.length, 3);
});
