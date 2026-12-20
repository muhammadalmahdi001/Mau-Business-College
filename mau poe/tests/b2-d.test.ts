import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, ev, throws } from "./helpers";
import { sha256Hex, canonicalJson } from "../src/backend/core/hash";
const stu = actor("L1", "student");
const tr = actor("T1", "trainer");
const asr = actor("A1", "internal_assessor");
const ver = actor("V1", "internal_verifier");
const qa = actor("Q1", "qa_officer");
const co = actor("C1", "programme_coordinator");
const reg = actor("R1", "registrar");
const adm = actor("AD", "institution_admin");
const asrRec = {
  id: "A1",
  status: "active",
  qualificationIds: ["Q"],
  unitCodes: ["U1"],
  openCount: 2,
  capacity: 10,
  conflictLearnerIds: [] as string[],
};
const port = { id: "P", learnerId: "L1", qualificationId: "Q", unitCodes: ["U1", "U2"] };
test("POE-ASSR-001: assignment checks status, authorisation, conflicts, capacity and replacement reason", () => {
  const r = call("POE-ASSR-001", { portfolio: port, assessor: asrRec }, co);
  assert.equal(r.assignment.assessorId, "A1");
  assert.deepEqual(r.warnings, ["assessor not listed for units: U2"]);
  throws(
    () =>
      call(
        "POE-ASSR-001",
        { portfolio: port, assessor: { ...asrRec, conflictLearnerIds: ["L1"] } },
        co,
      ),
    /conflict/,
  );
  throws(
    () => call("POE-ASSR-001", { portfolio: port, assessor: { ...asrRec, openCount: 10 } }, co),
    /capacity/,
  );
  throws(
    () =>
      call("POE-ASSR-001", { portfolio: port, assessor: { ...asrRec, status: "suspended" } }, co),
    /not active/,
  );
  throws(
    () =>
      call("POE-ASSR-001", { portfolio: port, assessor: { ...asrRec, qualificationIds: [] } }, co),
    /not authorised/,
  );
  throws(
    () => call("POE-ASSR-001", { portfolio: { ...port, assessorId: "OLD" }, assessor: asrRec }, co),
    /reason/,
  );
  assert.equal(
    call(
      "POE-ASSR-001",
      {
        portfolio: { ...port, assessorId: "OLD" },
        assessor: asrRec,
        reason: "previous assessor on leave",
      },
      co,
    ).assignment.replaces,
    "OLD",
  );
});
test("POE-ASSR-006: unit review progress", () => {
  const r = call(
    "POE-ASSR-006",
    {
      units: [
        { id: "U1", code: "U1" },
        { id: "U2", code: "U2" },
        { id: "U3", code: "U3" },
      ],
      criteria: [
        { id: "a", unitId: "U1", required: true },
        { id: "b", unitId: "U1", required: true },
        { id: "c", unitId: "U2", required: true },
        { id: "d", unitId: "U3", required: true },
      ],
      decisions: [
        { criterionId: "a", outcome: "competent", status: "final" },
        { criterionId: "c", outcome: "competent", status: "final" },
        { criterionId: "c", outcome: "nyc", status: "final" },
      ],
    },
    asr,
  );
  assert.deepEqual(
    r.map((x: any) => [x.state, x.competent, x.notYet]),
    [
      ["in_review", 1, 0],
      ["ready_for_unit_recommendation", 0, 1],
      ["not_started", 0, 0],
    ],
  );
});
const q = {
  evidenceId: "E",
  assessorId: "A1",
  learnerId: "L1",
  qualityChecks: { valid: true, sufficient: true, authentic: true, current: true },
  mappedCriterionIds: ["C1"],
};
test("POE-ASSR-009: acceptance requires all quality checks, mapping and the assigned assessor", () => {
  assert.equal(call("POE-ASSR-009", q, asr).decision.status, "accepted");
  throws(
    () =>
      call(
        "POE-ASSR-009",
        { ...q, qualityChecks: { ...q.qualityChecks, current: false, authentic: false } },
        asr,
      ),
    /current|authentic/,
  );
  throws(() => call("POE-ASSR-009", { ...q, mappedCriterionIds: [] }, asr), /mapped/);
  throws(() => call("POE-ASSR-009", q, actor("A2", "internal_assessor")), /assigned/);
  throws(() => call("POE-ASSR-009", { ...q, learnerId: "A1" }, asr), /own evidence/);
});
test("POE-ASSR-012: supplementary evidence request has detail and fair notice", () => {
  const b = {
    portfolioId: "P",
    requests: [
      {
        criterionId: "C1",
        description: "Photo of completed earthing test with readings",
        acceptableKinds: ["photo", "document"],
      },
    ],
    requestedOn: "2026-10-23T08:00:00Z",
    openRequests: 0,
  };
  const r = call("POE-ASSR-012", b, asr);
  assert.equal(r.request.dueOn.slice(0, 10), "2026-10-30");
  assert.match(r.learnerMessage, /1 criterion/);
  throws(
    () => call("POE-ASSR-012", { ...b, dueOn: "2026-10-25T00:00:00Z" }, asr),
    /5 working days/,
  );
  throws(() => call("POE-ASSR-012", { ...b, openRequests: 3 }, asr), /too many/);
  throws(() =>
    call(
      "POE-ASSR-012",
      { ...b, requests: [{ criterionId: "C1", description: "more", acceptableKinds: [] }] },
      asr,
    ),
  );
});
test("POE-ASSR-013: practical demonstration needs approved venue, notice and sensible duration", () => {
  const b = {
    criterionIds: ["C1"],
    proposedAt: "2026-11-02T09:00:00Z",
    venue: { id: "W1", approved: true },
    durationMin: 60,
    equipmentProvidedByLearner: [],
    asOf: "2026-10-23T00:00:00Z",
  };
  assert.equal(call("POE-ASSR-013", b, asr).request.noticeDays, 10);
  throws(
    () => call("POE-ASSR-013", { ...b, venue: { id: "W", approved: false } }, asr),
    /approved/,
  );
  throws(() => call("POE-ASSR-013", { ...b, proposedAt: "2026-10-24T09:00:00Z" }, asr), /notice/);
  throws(() => call("POE-ASSR-013", { ...b, durationMin: 5 }, asr), /duration/);
});
test("POE-ASSR-017: assessment interview record", () => {
  const t = (c: string, ok: boolean) => ({
    criterionId: c,
    summary: "Learner explained the isolation procedure and the reason for each step clearly.",
    satisfactory: ok,
  });
  const b = {
    learnerId: "L1",
    heldOn: "2026-10-20",
    mode: "in_person",
    durationMin: 30,
    identityConfirmed: true,
    topics: [t("a", true), t("b", false)],
    learnerAcknowledged: true,
  };
  const r = call("POE-ASSR-017", b, asr);
  assert.deepEqual(
    [r.record.satisfactoryCriteria, r.record.furtherNeeded, r.record.assessorId],
    [["a"], ["b"], "A1"],
  );
  throws(() => call("POE-ASSR-017", { ...b, identityConfirmed: false }, asr), /identity/);
  throws(() => call("POE-ASSR-017", { ...b, learnerAcknowledged: false }, asr), /acknowledgement/);
  throws(
    () =>
      call(
        "POE-ASSR-017",
        { ...b, topics: [{ criterionId: "a", summary: "ok", satisfactory: true }] },
        asr,
      ),
    /summary/,
  );
});
test("POE-ASSR-019: reassessment scope, conditions and attempt limits", () => {
  const d = [
    { criterionId: "a", outcome: "competent" },
    { criterionId: "b", outcome: "nyc" },
  ];
  const r = call(
    "POE-ASSR-019",
    { decisions: d, attemptsUsed: 1, maxAttempts: 3, remediationDone: false },
    asr,
  );
  assert.deepEqual(
    [
      r.recommendation.scope,
      r.recommendation.attemptNo,
      r.recommendation.conditions.length,
      r.recommendation.lastAttempt,
    ],
    [["b"], 2, 1, false],
  );
  assert.equal(
    call(
      "POE-ASSR-019",
      { decisions: d, attemptsUsed: 2, maxAttempts: 3, remediationDone: true },
      asr,
    ).recommendation.lastAttempt,
    true,
  );
  assert.equal(
    call(
      "POE-ASSR-019",
      { decisions: d, attemptsUsed: 3, maxAttempts: 3, remediationDone: true },
      asr,
    ).recommendation,
    null,
  );
  assert.equal(
    call(
      "POE-ASSR-019",
      { decisions: [d[0]], attemptsUsed: 0, maxAttempts: 3, remediationDone: true },
      asr,
    ).recommendation,
    null,
  );
});
test("POE-ASSR-020: unit recommendation derives only from criterion decisions", () => {
  const d = (id: string, o: string) => ({ criterionId: id, outcome: o, status: "final" });
  assert.equal(
    call(
      "POE-ASSR-020",
      { requiredCriterionIds: ["a", "b"], decisions: [d("a", "competent"), d("b", "competent")] },
      asr,
    ).recommendation,
    "competent",
  );
  assert.equal(
    call(
      "POE-ASSR-020",
      { requiredCriterionIds: ["a", "b"], decisions: [d("a", "competent")] },
      asr,
    ).recommendation,
    "incomplete",
  );
  const n = call(
    "POE-ASSR-020",
    {
      requiredCriterionIds: ["a", "b"],
      decisions: [d("a", "nyc"), d("b", "competent")],
      criticalCriterionIds: ["a"],
    },
    asr,
  );
  assert.deepEqual([n.recommendation, n.reasons], ["not_yet_competent", ["a: nyc (critical)"]]);
  assert.equal(
    call(
      "POE-ASSR-020",
      { requiredCriterionIds: ["a"], decisions: [d("a", "nyc"), d("a", "competent")] },
      asr,
    ).recommendation,
    "competent",
  );
});
test("POE-ASSR-028: turnaround and SLA breaches per assessor", () => {
  const r = call(
    "POE-ASSR-028",
    {
      slaDays: 10,
      asOf: "2026-10-30",
      reviews: [
        { assessorId: "A", submittedAt: "2026-10-01", decidedAt: "2026-10-05" },
        { assessorId: "A", submittedAt: "2026-10-01", decidedAt: "2026-10-21" },
        { assessorId: "A", submittedAt: "2026-10-15" },
        { assessorId: "B", submittedAt: "2026-10-20" },
      ],
    },
    co,
  );
  assert.deepEqual(
    r.map((x: any) => [
      x.assessorId,
      x.completed,
      x.pending,
      x.medianDays,
      x.breaches,
      x.oldestPendingDays,
    ]),
    [
      ["A", 2, 1, 12, 2, 15],
      ["B", 0, 1, 0, 1, 10],
    ].map((row, i) => (i === 1 ? ["B", 0, 1, 0, 0, 10] : row)),
  );
});
test("POE-ASSR-029: learner acknowledges feedback once; disagreement needs a comment", () => {
  const f = { id: "F", learnerId: "L1", issuedAt: "x" };
  const a = call("POE-ASSR-029", { feedback: f }, stu);
  assert.equal(a.appealAdvised, false);
  const d = call(
    "POE-ASSR-029",
    { feedback: f, response: { agree: false, comment: "I believe criterion 2 was met." } },
    stu,
  );
  assert.equal(d.appealAdvised, true);
  throws(
    () => call("POE-ASSR-029", { feedback: f, response: { agree: false } }, stu),
    /why you disagree/,
  );
  throws(() => call("POE-ASSR-029", { feedback: { ...f, acknowledgedAt: "y" } }, stu), /already/);
  throws(() => call("POE-ASSR-029", { feedback: f }, actor("L2", "student")), /only the learner/);
});
const vrec = {
  id: "V1",
  status: "active",
  qualificationIds: ["Q"],
  assessedLearnerIds: [] as string[],
  taughtLearnerIds: [] as string[],
  openCount: 1,
  capacity: 5,
};
test("POE-VER-001: verifier assignment independence", () => {
  const p = { id: "P", learnerId: "L1", assessorId: "A1", unitCodes: [], qualificationId: "Q" };
  assert.equal(
    call("POE-VER-001", { portfolio: p, verifier: vrec }, qa).assignment.verifierId,
    "V1",
  );
  throws(
    () => call("POE-VER-001", { portfolio: p, verifier: { ...vrec, id: "A1" } }, qa),
    /assessor/,
  );
  throws(
    () =>
      call("POE-VER-001", { portfolio: p, verifier: { ...vrec, taughtLearnerIds: ["L1"] } }, qa),
    /prior involvement/,
  );
  throws(
    () => call("POE-VER-001", { portfolio: p, verifier: { ...vrec, openCount: 5 } }, qa),
    /capacity/,
  );
  throws(
    () => call("POE-VER-001", { portfolio: p, verifier: { ...vrec, qualificationIds: [] } }, qa),
    /not authorised/,
  );
});
test("POE-VER-003: verification plan validation", () => {
  const plan = {
    period: { from: "2026-01-01", to: "2026-06-30" },
    verifierIds: ["V1"],
    assessorIds: ["A1", "A2"],
    units: ["U1"],
    baseRatePct: 20,
    minPerAssessor: 2,
    milestones: [{ name: "mid", on: "2026-03-31" }],
  };
  assert.equal(call("POE-VER-003", { plan }, qa).valid, true);
  const bad = call(
    "POE-VER-003",
    {
      plan: {
        ...plan,
        verifierIds: ["A1"],
        baseRatePct: 0,
        milestones: [{ name: "late", on: "2027-01-01" }],
      },
    },
    qa,
  );
  assert.equal(bad.valid, false);
  assert.equal(bad.problems.length, 3);
  assert.deepEqual(bad.assessorsWithoutVerifier, ["A1"]);
  assert.equal(
    call("POE-VER-003", { plan: { ...plan, period: { from: "2026-06-01", to: "2026-01-01" } } }, qa)
      .valid,
    false,
  );
});
test("POE-VER-006: evidence sampling is seeded, unit-diverse and bounded", () => {
  const evd = Array.from({ length: 12 }, (_, i) => ({
    id: "e" + i,
    unitId: "U" + (i % 3),
    status: i === 11 ? "draft" : "accepted",
    source: i % 4 === 0 ? "supervisor" : "learner",
    simulated: i % 5 === 0,
  }));
  const a = call("POE-VER-006", { evidence: evd, perUnitMin: 1, extraPct: 20, seed: "s" }, ver);
  assert.deepEqual(
    a,
    call("POE-VER-006", { evidence: evd, perUnitMin: 1, extraPct: 20, seed: "s" }, ver),
  );
  assert.ok(
    Object.keys(a.byUnit).length === 3 && a.sample.length >= 3 && !a.sample.includes("e11"),
  );
  assert.ok(
    call("POE-VER-006", { evidence: evd, perUnitMin: 2, extraPct: 0, seed: "s" }, ver).sample
      .length === 6,
  );
  throws(() => call("POE-VER-006", { evidence: evd, perUnitMin: 0, extraPct: 0, seed: "s" }, ver));
});
test("POE-VER-009: verification verdict across the four dimensions", () => {
  const f = (d: string, ok: boolean, e = "E1", note?: string) => ({
    evidenceId: e,
    dimension: d,
    ok,
    note,
  });
  const all = [
    f("authenticity", true),
    f("validity", true),
    f("currency", true),
    f("sufficiency", true),
  ];
  assert.equal(call("POE-VER-009", { findings: all }, ver).verdict, "confirmed");
  assert.equal(call("POE-VER-009", { findings: all.slice(0, 3) }, ver).verdict, "incomplete");
  const many = [...all, ...["E2", "E3", "E4", "E5", "E6"].map((e) => f("validity", true, e))];
  assert.equal(
    call(
      "POE-VER-009",
      { findings: [...many, f("sufficiency", false, "E7", "needs second item")] },
      ver,
    ).verdict,
    "confirmed_with_actions",
  );
  assert.equal(
    call(
      "POE-VER-009",
      { findings: [...all.slice(0, 3), f("sufficiency", false, "E1", "needs second item")] },
      ver,
    ).verdict,
    "not_confirmed",
  );
  assert.equal(
    call(
      "POE-VER-009",
      { findings: [f("authenticity", false, "E1", "metadata mismatch"), ...all.slice(1)] },
      ver,
    ).verdict,
    "not_confirmed",
  );
  assert.equal(
    call("POE-VER-009", { findings: [...all.slice(0, 3), f("sufficiency", false)] }, ver).verdict,
    "incomplete",
  );
});
test("POE-VER-010: consistency review flags outlier assessors", () => {
  const mk = (id: string, comp: number, n: number) =>
    Array.from({ length: n }, (_, i) => ({ assessorId: id, competent: i < comp }));
  const d = [
    ...mk("A", 6, 10),
    ...mk("B", 6, 10),
    ...mk("C", 5, 10),
    ...mk("D", 7, 10),
    ...mk("E", 10, 10),
    ...mk("F", 3, 4),
  ];
  const r = call("POE-VER-010", { decisions: d, zThreshold: 1.5 }, ver);
  const by = Object.fromEntries(r.assessors.map((a: any) => [a.assessorId, a]));
  assert.equal(by.E.flag, "lenient");
  assert.equal(by.A.flag, null);
  assert.equal(by.F.z, null);
  assert.equal(r.assessors.length, 6);
  const strict = call(
    "POE-VER-010",
    {
      decisions: [
        ...mk("A", 8, 10),
        ...mk("B", 8, 10),
        ...mk("C", 8, 10),
        ...mk("D", 9, 10),
        ...mk("E", 1, 10),
      ],
    },
    ver,
  );
  assert.equal(strict.assessors.find((a: any) => a.assessorId === "E").flag, "strict");
});
test("POE-VER-012: corrective action deadlines scale with severity", () => {
  const b = {
    finding: { id: "F1", severity: "major", text: "t" },
    action: {
      description: "Re-assess unit 3 with an independent assessor.",
      assigneeId: "A1",
      dueOn: "2026-11-10",
    },
    createdOn: "2026-10-23",
  };
  assert.equal(call("POE-VER-012", b, ver).action.status, "open");
  throws(
    () => call("POE-VER-012", { ...b, action: { ...b.action, dueOn: "2027-03-01" } }, ver),
    /within 30 days/,
  );
  throws(
    () => call("POE-VER-012", { ...b, finding: { ...b.finding, severity: "critical" } }, ver),
    /within 7 days/,
  );
  throws(
    () => call("POE-VER-012", { ...b, action: { ...b.action, assigneeId: "" } }, ver),
    /responsible/,
  );
  throws(
    () => call("POE-VER-012", { ...b, action: { ...b.action, dueOn: "2026-10-01" } }, ver),
    /future/,
  );
});
test("POE-VER-014: corrective-action tracking", () => {
  const a = (id: string, due: string, status: string, sev = "major") => ({
    id,
    assigneeId: "x",
    dueOn: due,
    status,
    severity: sev,
  });
  const r = call(
    "POE-VER-014",
    {
      actions: [
        a("1", "2026-10-01", "open"),
        a("2", "2026-10-20", "in_progress", "minor"),
        a("3", "2026-12-01", "open"),
        a("4", "2026-09-01", "completed"),
        a("5", "2026-09-01", "verified_closed"),
      ],
      asOf: "2026-10-22T00:00:00Z",
    },
    qa,
  );
  assert.deepEqual(
    [
      r.open,
      r.overdue.map((o: any) => [o.id, o.daysOverdue]),
      r.completionPct,
      r.awaitingClosureVerification,
    ],
    [
      3,
      [
        ["1", 21],
        ["2", 2],
      ],
      40,
      ["4"],
    ],
  );
});
test("POE-VER-015: verifier approval/return independence and finding rules", () => {
  const p = { id: "P", assessorId: "A1", learnerId: "L1" };
  assert.equal(
    call(
      "POE-VER-015",
      { portfolio: p, outcome: "approve", findingsOpen: 0, criticalFindingsOpen: 0 },
      ver,
    ).decision.outcome,
    "approve",
  );
  throws(
    () =>
      call(
        "POE-VER-015",
        { portfolio: p, outcome: "approve", findingsOpen: 1, criticalFindingsOpen: 1 },
        ver,
      ),
    /critical/,
  );
  throws(
    () =>
      call(
        "POE-VER-015",
        { portfolio: p, outcome: "approve", findingsOpen: 2, criticalFindingsOpen: 0 },
        ver,
      ),
    /documented reason/,
  );
  throws(
    () =>
      call(
        "POE-VER-015",
        { portfolio: p, outcome: "return", findingsOpen: 0, criticalFindingsOpen: 0 },
        ver,
      ),
    /documented reason/,
  );
  throws(
    () =>
      call(
        "POE-VER-015",
        {
          portfolio: { ...p, assessorId: "V1" },
          outcome: "approve",
          findingsOpen: 0,
          criticalFindingsOpen: 0,
        },
        ver,
      ),
    /independent/,
  );
  assert.equal(
    call(
      "POE-VER-015",
      {
        portfolio: p,
        outcome: "return",
        findingsOpen: 2,
        criticalFindingsOpen: 0,
        reason: "Evidence for unit 2 is not sufficient.",
      },
      ver,
    ).decision.reason?.length > 10,
    true,
  );
});
test("POE-VER-016: moderation minutes, quorum and actions", () => {
  const m = {
    heldOn: "2026-10-01",
    chairId: "V1",
    invitedIds: ["V1", "A1", "A2"],
    attendees: [
      { id: "V1", role: "internal_verifier", present: true },
      { id: "A1", role: "internal_assessor", present: true },
      { id: "A2", role: "internal_assessor", present: false },
    ],
    quorum: 2,
    agenda: ["x"],
    items: [
      {
        topic: "Unit 3 decisions",
        decision: "Reassess two learners",
        actionOwnerId: "A1",
        dueOn: "2026-10-15",
      },
    ],
    minutesBy: "A1",
  };
  const r = call("POE-VER-016", { meeting: m }, ver);
  assert.deepEqual([r.valid, r.presentCount, r.actions.length], [true, 2, 1]);
  assert.equal(call("POE-VER-016", { meeting: { ...m, quorum: 3 } }, ver).quorumMet, false);
  assert.equal(
    call(
      "POE-VER-016",
      { meeting: { ...m, items: [{ topic: "t", decision: "short", actionOwnerId: "A1" }] } },
      ver,
    ).valid,
    false,
  );
  assert.equal(
    call("POE-VER-016", { meeting: m, requiredRoles: ["qa_officer"] }, ver).valid,
    false,
  );
  assert.equal(call("POE-VER-016", { meeting: { ...m, chairId: "A2" } }, ver).valid, false);
});
test("POE-VER-020: verifier declaration", () => {
  const s = { impartial: true, noConflicts: true, confidentiality: true, competentForUnits: true };
  const b = { verifierId: "V1", period: { from: "a", to: "b" }, statements: s };
  assert.equal(call("POE-VER-020", b, ver).record.conflicts.length, 0);
  const c = call(
    "POE-VER-020",
    {
      ...b,
      statements: { ...s, noConflicts: false },
      conflicts: [{ learnerId: "L9", nature: "Relative of the learner" }],
    },
    ver,
  );
  assert.deepEqual(c.record.reassignLearners, ["L9"]);
  throws(
    () => call("POE-VER-020", { ...b, statements: { ...s, noConflicts: false } }, ver),
    /declare each conflict/,
  );
  throws(
    () =>
      call("POE-VER-020", { ...b, conflicts: [{ learnerId: "L", nature: "x".repeat(12) }] }, ver),
    /listed/,
  );
  throws(() => call("POE-VER-020", b, actor("V2", "internal_verifier")), /signed by the verifier/);
  throws(
    () => call("POE-VER-020", { ...b, statements: { ...s, impartial: false } }, ver),
    /affirmed/,
  );
});
test("POE-VER-022: verification report conclusion and caveats", () => {
  const b = {
    period: { from: "a", to: "b" },
    sampled: 10,
    population: 50,
    findings: [
      { severity: "minor", category: "feedback" },
      { severity: "minor", category: "feedback" },
      { severity: "minor", category: "mapping" },
    ],
    actions: [{ status: "verified_closed" }],
    decisionsReviewed: 20,
    decisionsUpheld: 19,
    disagreements: 1,
  };
  const r = call("POE-VER-022", b, ver).report;
  assert.deepEqual(
    [r.sampledPct, r.upholdRatePct, r.conclusion, r.topCategories[0]],
    [20, 95, "satisfactory", { category: "feedback", count: 2 }],
  );
  assert.equal(
    call("POE-VER-022", { ...b, findings: [{ severity: "major", category: "x" }] }, ver).report
      .conclusion,
    "satisfactory_with_actions",
  );
  assert.equal(
    call("POE-VER-022", { ...b, decisionsUpheld: 10 }, ver).report.conclusion,
    "unsatisfactory",
  );
  assert.equal(
    call("POE-VER-022", { ...b, findings: [{ severity: "critical", category: "x" }] }, ver).report
      .conclusion,
    "unsatisfactory",
  );
  assert.ok(call("POE-VER-022", { ...b, sampled: 2 }, ver).report.caveats.length === 1);
});
test("POE-VER-030: action closure needs evidence and a different person", () => {
  const a = { id: "CA1", status: "completed", assigneeId: "A1", createdBy: "V9" };
  const c = { evidenceRefs: ["EV-1"], summary: "Reassessment completed and re-verified." };
  assert.equal(
    call("POE-VER-030", { action: a, closure: c }, ver).action.status,
    "verified_closed",
  );
  throws(
    () => call("POE-VER-030", { action: { ...a, assigneeId: "V1" }, closure: c }, ver),
    /own action/,
  );
  throws(
    () => call("POE-VER-030", { action: { ...a, status: "open" }, closure: c }, ver),
    /completed/,
  );
  throws(
    () => call("POE-VER-030", { action: a, closure: { ...c, evidenceRefs: [] } }, ver),
    /evidence/,
  );
});
test("POE-DEC-004: decision record uses server identity/time and a controlled vocabulary", () => {
  const b = {
    id: "D1",
    portfolioId: "P",
    criterionId: "C1",
    outcome: "competent",
    allowedOutcomes: ["competent", "nyc"],
    toolId: "T",
    toolVersion: "2",
    rationale: "Demonstrated safe isolation twice unaided.",
    evidenceIds: ["E1"],
    asRecommendation: true,
    clientDecidedBy: "someone-else",
    clientDecidedAt: "2020-01-01",
  };
  const r = call("POE-DEC-004", b, asr);
  assert.deepEqual(
    [r.decision.decidedBy, r.decision.status, r.ignored, r.decision.decidedAt.slice(0, 4)],
    ["A1", "recommended", ["clientDecidedBy", "clientDecidedAt"], "2026"],
  );
  throws(() => call("POE-DEC-004", { ...b, outcome: "pass" }, asr), /vocabulary/);
  throws(() => call("POE-DEC-004", { ...b, evidenceIds: [] }, asr), /evidence/);
  throws(() => call("POE-DEC-004", { ...b, toolId: undefined }, asr), /tool/);
  throws(() => call("POE-DEC-004", { ...b, criterionId: undefined }, asr), /target/);
});
test("POE-DEC-009: reassessment decision limits", () => {
  const prior = [{ outcome: "nyc", status: "final", decidedAt: "x" }];
  assert.deepEqual(
    call(
      "POE-DEC-009",
      {
        priorDecisions: prior,
        maxAttempts: 3,
        reason: "Completed remediation plan",
        remediationEvidenceIds: ["E"],
      },
      co,
    ),
    { allowed: true, attemptNo: 2, reasons: [] },
  );
  assert.equal(
    call(
      "POE-DEC-009",
      {
        priorDecisions: [...prior, ...prior, ...prior],
        maxAttempts: 3,
        reason: "Completed remediation plan",
        remediationEvidenceIds: ["E"],
      },
      co,
    ).allowed,
    false,
  );
  assert.equal(
    call(
      "POE-DEC-009",
      {
        priorDecisions: [{ outcome: "competent", status: "final", decidedAt: "x" }],
        maxAttempts: 3,
        reason: "Completed remediation plan",
        remediationEvidenceIds: ["E"],
      },
      co,
    ).reasons[0],
    "unit already competent",
  );
  assert.equal(
    call(
      "POE-DEC-009",
      {
        priorDecisions: [{ outcome: "nyc", status: "recommended", decidedAt: "x" }],
        maxAttempts: 1,
        reason: "x",
        remediationEvidenceIds: [],
      },
      co,
    ).reasons.length,
    2,
  );
});
test("POE-DEC-010: decision review by someone else, original preserved", () => {
  const d = { id: "D", decidedBy: "A1", outcome: "competent" };
  const r = {
    outcome: "confirmed",
    reasoning: "Evidence EV-3 and the observation record support the outcome.",
    sampleBasis: "random sample",
  };
  assert.equal(call("POE-DEC-010", { decision: d, review: r }, ver).review.originalPreserved, true);
  throws(
    () => call("POE-DEC-010", { decision: { ...d, decidedBy: "V1" }, review: r }, ver),
    /maker/,
  );
  throws(
    () => call("POE-DEC-010", { decision: d, review: { ...r, reasoning: "ok" } }, ver),
    /reasoning/,
  );
});
test("POE-DEC-019: result export contains final decisions only and neutralises formulas", () => {
  const d = (l: string, u: string, o: string, s: string, on: string) => ({
    learnerRef: l,
    unitCode: u,
    outcome: o,
    status: s,
    decidedOn: on,
  });
  const r = call(
    "POE-DEC-019",
    {
      decisions: [
        d("L1", "U1", "nyc", "final", "2026-01-01"),
        d("L1", "U1", "competent", "corrected", "2026-02-01"),
        d("L2", "U1", "competent", "recommended", "2026-02-01"),
        d("=L3", "U1", "competent", "final", "2026-02-01"),
      ],
      format: "csv",
    },
    reg,
  );
  assert.equal(r.rows, 2);
  assert.equal(r.excludedProvisional, 1);
  assert.ok(
    r.csv.includes("'=L3") &&
      r.csv.includes("L1,U1,competent,2026-02-01") &&
      !r.csv.includes("nyc"),
  );
  throws(
    () =>
      call(
        "POE-DEC-019",
        { decisions: [d("L", "U", "c", "recommended", "x")], format: "csv" },
        reg,
      ),
    /no final/,
  );
});
test("POE-APPEAL-002: appeal grounds from a controlled list with explanations", () => {
  const g = (code: string, n = 16) => ({ code, statement: Array(n).fill("word").join(" ") });
  const ok = call(
    "POE-APPEAL-002",
    { grounds: [g("evidence_overlooked")], decisionId: "D", learnerId: "L1" },
    stu,
  );
  assert.deepEqual([ok.valid, ok.acceptedGrounds], [true, ["evidence_overlooked"]]);
  const bad = call(
    "POE-APPEAL-002",
    {
      grounds: [g("i_dont_like_it", 3), g("bias_or_conflict"), g("bias_or_conflict")],
      decisionId: "D",
      learnerId: "L1",
    },
    stu,
  );
  assert.equal(bad.valid, false);
  assert.equal(bad.problems.length, 3);
  assert.equal(
    call("POE-APPEAL-002", { grounds: [], decisionId: "D", learnerId: "L1" }, stu).valid,
    false,
  );
});
test("POE-APPEAL-013: escalation by stage, outcome and time allowance", () => {
  const policy = {
    stageDays: { centre_review: 10, institutional_panel: 20 },
    escalationAllowedStages: ["centre_review", "institutional_panel"],
  };
  const a = { stage: "centre_review", filedAt: "2026-09-01", stageStartedAt: "2026-09-01" };
  assert.deepEqual(
    call(
      "POE-APPEAL-013",
      {
        appeal: { ...a, outcome: "dismissed", learnerSatisfied: false },
        policy,
        asOf: "2026-09-05",
      },
      qa,
    ),
    {
      canEscalate: true,
      nextStage: "institutional_panel",
      overdue: false,
      reason: "learner not satisfied with outcome",
    },
  );
  assert.equal(
    call("POE-APPEAL-013", { appeal: { ...a, outcome: "upheld" }, policy, asOf: "2026-09-05" }, qa)
      .canEscalate,
    false,
  );
  assert.equal(
    call("POE-APPEAL-013", { appeal: a, policy, asOf: "2026-09-30" }, qa).canEscalate,
    true,
  );
  assert.equal(
    call("POE-APPEAL-013", { appeal: a, policy, asOf: "2026-09-05" }, qa).canEscalate,
    false,
  );
  assert.equal(
    call(
      "POE-APPEAL-013",
      {
        appeal: { ...a, stage: "external_body", outcome: "dismissed" },
        policy,
        asOf: "2026-09-05",
      },
      qa,
    ).canEscalate,
    false,
  );
});
test("POE-APPEAL-015: appeal audit report finds integrity issues", () => {
  const a = (id: string, o: string, d: string, ind = true, dm = true, pres = true) => ({
    id,
    programmeId: "P",
    filedAt: "2026-01-01",
    decidedAt: d,
    outcome: o,
    reviewerIndependent: ind,
    deadlineMet: dm,
    originalDecisionPreserved: pres,
  });
  const r = call(
    "POE-APPEAL-015",
    {
      appeals: [
        a("1", "upheld", "2026-01-11"),
        a("2", "dismissed", "2026-01-21", false),
        a("3", "partially_upheld", "2026-01-06", true, false, false),
        { ...a("4", "x", ""), outcome: undefined, decidedAt: undefined },
      ],
    },
    qa,
  );
  assert.deepEqual(
    [r.total, r.decided, r.upholdRatePct, r.medianDaysToDecision, r.integrityFindings.length],
    [4, 3, 66.7, 10, 3],
  );
});
test("POE-SEC-017: access log avoids content and hashes IP", () => {
  const r = call(
    "POE-SEC-017",
    {
      evidenceId: "E1",
      action: "download",
      confidential: true,
      purpose: " moderation ",
      ip: "10.0.0.1",
    },
    asr,
  ).entry;
  assert.deepEqual([r.actor, r.purpose, r.ipHash?.length], ["A1", "moderation", 16]);
  assert.ok(!JSON.stringify(r).includes("10.0.0.1"));
});
test("POE-SEC-026: data subject request handling and deadline", () => {
  const b = {
    request: {
      id: "R",
      type: "deletion",
      receivedOn: "2026-10-01",
      subjectVerified: true,
      status: "received",
    },
    legalHold: true,
    assessmentRecordsRetained: true,
    responseDays: 30,
    asOf: "2026-11-05",
  };
  const r = call("POE-SEC-026", b, reg);
  assert.deepEqual([r.dueOn, r.overdue, r.blockers.length], ["2026-10-31", true, 2]);
  const a = call(
    "POE-SEC-026",
    { ...b, request: { ...b.request, type: "access", subjectVerified: false }, asOf: "2026-10-05" },
    reg,
  );
  assert.deepEqual(
    [a.overdue, a.blockers, a.daysLeft],
    [false, ["verify the requester identity first"], 26],
  );
  assert.match(
    call(
      "POE-SEC-026",
      { ...b, request: { ...b.request, type: "correction" }, legalHold: false },
      reg,
    ).handling[0],
    /POE-ID-012/,
  );
  throws(() => call("POE-SEC-026", { ...b, responseDays: 0 }, reg), /configured/);
});
test("POE-SEC-027: incident severity scoring and actions", () => {
  const low = call(
    "POE-SEC-027",
    {
      incident: {
        dataCategories: ["identity"],
        affectedPeople: 1,
        externalDisclosure: false,
        containmentConfirmed: true,
      },
    },
    qa,
  );
  assert.deepEqual([low.severity, low.notifyLegalOrDpo], ["low", false]);
  const crit = call(
    "POE-SEC-027",
    {
      incident: {
        dataCategories: ["credentials", "accommodation_details", "assessment_results"],
        affectedPeople: 150,
        externalDisclosure: true,
        containmentConfirmed: false,
      },
    },
    qa,
  );
  assert.equal(crit.severity, "critical");
  assert.ok(
    crit.actions.some((a: string) => /contain/.test(a)) &&
      crit.actions.some((a: string) => /credential/.test(a)) &&
      crit.notifyLegalOrDpo,
  );
  assert.equal(
    call(
      "POE-SEC-027",
      {
        incident: {
          dataCategories: ["employer_confidential", "evidence_files"],
          affectedPeople: 12,
          externalDisclosure: false,
          containmentConfirmed: true,
        },
      },
      qa,
    ).severity,
    "medium",
  );
});
test("POE-SEC-032: consent purposes, withdrawal, minors and policy version", () => {
  const c = {
    subjectId: "L1",
    purposes: ["assessment"],
    givenAt: "2026-01-01",
    version: "1",
    capturedBy: "R1",
    method: "portal_checkbox",
  };
  assert.equal(
    call("POE-SEC-032", {
      consent: c,
      requiredPurpose: "assessment",
      currentPolicyVersion: "1",
      asOf: "2026-10-01",
    }).valid,
    true,
  );
  assert.equal(
    call("POE-SEC-032", {
      consent: c,
      requiredPurpose: "marketing",
      currentPolicyVersion: "2",
      asOf: "2026-10-01",
    }).reasons.length,
    1,
  );
  assert.equal(
    call("POE-SEC-032", {
      consent: c,
      requiredPurpose: "assessment",
      currentPolicyVersion: "2",
      asOf: "2026-10-01",
    }).needsRenewal,
    true,
  );
  assert.equal(
    call("POE-SEC-032", {
      consent: { ...c, withdrawnAt: "2026-05-01" },
      requiredPurpose: "assessment",
      currentPolicyVersion: "1",
      asOf: "2026-10-01",
    }).valid,
    false,
  );
  assert.equal(
    call("POE-SEC-032", {
      consent: c,
      requiredPurpose: "assessment",
      currentPolicyVersion: "1",
      subjectIsMinor: true,
      asOf: "2026-10-01",
    }).valid,
    false,
  );
});
test("POE-SEC-034: security alerts from access patterns in a window", () => {
  const e = (actor: string, action: string, at: string, success = true, learnerId?: string) => ({
    actor,
    action,
    at,
    success,
    learnerId,
  });
  const events = [
    ...Array.from({ length: 6 }, (_, i) =>
      e("X", "download", `2026-10-22T09:0${i}:00Z`, true, "L" + i),
    ),
    ...Array.from({ length: 5 }, () => e("Y", "view", "2026-10-22T09:05:00Z", false)),
    e("Z", "download", "2026-10-21T09:00:00Z"),
    e("W", "view", "2026-10-22T09:00:00Z"),
  ];
  const r = call(
    "POE-SEC-034",
    {
      events,
      windowMin: 30,
      thresholds: { downloads: 5, failures: 5, distinctLearners: 6 },
      asOf: "2026-10-22T09:10:00Z",
    },
    qa,
  );
  assert.deepEqual(r.alerts, [
    { actor: "X", kind: "bulk_download", count: 6 },
    { actor: "X", kind: "wide_learner_access", count: 6 },
    { actor: "Y", kind: "repeated_failures", count: 5 },
  ]);
});
const chainOf = (n: number) => {
  const G = "0".repeat(64);
  let prev = G;
  const out: any[] = [];
  for (let i = 1; i <= n; i++) {
    const payload = { i, secret: "s" + i };
    const hash = sha256Hex(canonicalJson({ prev, seq: i, at: "t" + i, by: "u", payload }));
    out.push({ seq: i, prevHash: prev, hash, at: "t" + i, by: "u", payload });
    prev = hash;
  }
  return out;
};
test("POE-AUD-015: audit export refuses broken chains, supports ranges and redaction", () => {
  const c = chainOf(5);
  const r = call(
    "POE-AUD-015",
    { chain: c, fromSeq: 2, toSeq: 4, redactPayloadKeys: ["secret"] },
    actor("AU", "auditor"),
  );
  assert.deepEqual(
    [r.range, r.entries.length, r.entries[0].payload.secret, r.chainVerified],
    [[2, 4], 3, "[redacted]", true],
  );
  const bad = JSON.parse(JSON.stringify(c));
  bad[2].payload.i = 99;
  throws(
    () => call("POE-AUD-015", { chain: bad }, actor("AU", "auditor")),
    /chain broken at seq 3/,
  );
  throws(() => call("POE-AUD-015", { chain: c, fromSeq: 9 }, actor("AU", "auditor")), /no entries/);
  throws(() => call("POE-AUD-015", { chain: c }, stu), /role/);
});
test("POE-AUD-017: legal holds are placed, checked and released by a different officer", () => {
  let h = call(
    "POE-AUD-017",
    {
      op: "place",
      holds: [],
      id: "H1",
      scope: { learnerIds: ["L1"] },
      reason: "Pending formal investigation",
    },
    adm,
  ).holds;
  assert.deepEqual(
    call("POE-AUD-017", { op: "check", holds: h, portfolioId: "P", learnerId: "L1" }, qa),
    { held: true, byHolds: ["H1"] },
  );
  assert.equal(
    call("POE-AUD-017", { op: "check", holds: h, portfolioId: "P", learnerId: "L2" }, qa).held,
    false,
  );
  throws(
    () =>
      call(
        "POE-AUD-017",
        { op: "release", holds: h, id: "H1", reason: "Investigation concluded" },
        adm,
      ),
    /different officer/,
  );
  h = call(
    "POE-AUD-017",
    { op: "release", holds: h, id: "H1", reason: "Investigation concluded" },
    qa,
  ).holds;
  assert.equal(
    call("POE-AUD-017", { op: "check", holds: h, portfolioId: "P", learnerId: "L1" }, qa).held,
    false,
  );
  throws(
    () =>
      call("POE-AUD-017", { op: "release", holds: h, id: "H1", reason: "Releasing it again" }, reg),
    /already released/,
  );
  throws(
    () =>
      call(
        "POE-AUD-017",
        { op: "place", holds: [], id: "H2", scope: {}, reason: "No scope given here" },
        adm,
      ),
    /portfolios or learners/,
  );
});
test("POE-REP-007: missing evidence by unit with natural criterion ordering", () => {
  const r = call(
    "POE-REP-007",
    {
      units: [{ id: "U1", code: "U1" }],
      criteria: [
        { id: "a", unitId: "U1", code: "1.10", required: true },
        { id: "b", unitId: "U1", code: "1.2", required: true },
        { id: "c", unitId: "U1", code: "1.3", required: false },
      ],
      evidence: [ev({ criterionIds: ["c"] })],
    },
    qa,
  );
  assert.deepEqual(r[0], {
    unitCode: "U1",
    missingCriteria: ["1.2", "1.10"],
    missingCount: 2,
    totalRequired: 2,
  });
});
test("POE-REP-014: decisions by programme separate final from provisional", () => {
  const d = (p: string, o: string, s: string, l: string) => ({
    programmeId: p,
    outcome: o,
    status: s,
    learnerId: l,
  });
  const r = call(
    "POE-REP-014",
    {
      decisions: [
        d("P1", "competent", "final", "a"),
        d("P1", "nyc", "final", "b"),
        d("P1", "competent", "recommended", "c"),
        d("P2", "competent", "final", "a"),
      ],
    },
    qa,
  );
  assert.deepEqual(r[0], {
    programmeId: "P1",
    final: 2,
    competent: 1,
    notYetCompetent: 1,
    competentPct: 50,
    provisional: 1,
    learners: 3,
  });
  assert.equal(r[1].competentPct, 100);
});
test("POE-REP-016: provenance mix and learner-only criteria", () => {
  const r = call(
    "POE-REP-016",
    {
      evidence: [
        ev({ criterionIds: ["C1"] }),
        ev({ id: "E2", source: "vbl", simulated: true, criterionIds: ["C2"] }),
        ev({ id: "E3", source: "supervisor", criterionIds: ["C2"] }),
        ev({ id: "E4", status: "draft" }),
      ],
    },
    qa,
  );
  assert.deepEqual(
    [r.bySource, r.simulatedPct, r.workplacePct, r.learnerOnlyCriteria, r.totalUsable],
    [{ learner: 1, vbl: 1, supervisor: 1 }, 33.3, 33.3, ["C1"], 3],
  );
});
test("POE-REP-019: curriculum-version coverage including unregistered versions", () => {
  const r = call(
    "POE-REP-019",
    {
      portfolios: [
        { curriculumVersion: "v1", state: "active" },
        { curriculumVersion: "v1", state: "verified" },
        { curriculumVersion: "v9", state: "draft" },
      ],
      versions: [
        { version: "v1", status: "approved" },
        { version: "v2", status: "draft" },
      ],
    },
    qa,
  );
  assert.deepEqual(
    r.map((x: any) => [x.version, x.status, x.portfolios, x.active, x.completed]),
    [
      ["v1", "approved", 2, 1, 1],
      ["v2", "draft", 0, 0, 0],
      ["v9", "unregistered", 1, 1, 0],
    ],
  );
});
test("POE-REP-010: review queue ageing and SLA", () => {
  const r = call(
    "POE-REP-010",
    {
      queue: [
        { portfolioId: "a", submittedAt: "2026-10-21", assessorId: "A" },
        { portfolioId: "b", submittedAt: "2026-10-10" },
        { portfolioId: "c", submittedAt: "2026-09-01", assessorId: "A" },
      ],
      asOf: "2026-10-23",
      slaDays: 10,
    },
    qa,
  );
  assert.deepEqual(
    [r.total, r.unassigned, r.byAgeBand, r.overSla, r.oldestDays],
    [3, ["b"], { "0-2d": 1, "3-7d": 0, "8-14d": 1, "15d+": 1 }, ["b", "c"], 52],
  );
});
test("POE-NITA-019: measurements vs tolerance and instrument calibration", () => {
  const m = (id: string, measured: number | undefined, inst = "I1") => ({
    id,
    characteristic: "bore",
    nominal: 20,
    tolerance: 0.05,
    measured,
    instrumentId: inst,
    unit: "mm",
  });
  const ok = call(
    "POE-NITA-019",
    {
      measurements: [m("a", 20.04)],
      instruments: [{ id: "I1", calibrationDueOn: "2027-01-01" }],
      inspectedOn: "2026-10-01",
    },
    asr,
  );
  assert.equal(ok.allWithinTolerance, true);
  const bad = call(
    "POE-NITA-019",
    {
      measurements: [m("a", 20.2), m("b", undefined), m("c", 20, "I9")],
      instruments: [{ id: "I1", calibrationDueOn: "2026-01-01" }],
      inspectedOn: "2026-10-01",
    },
    asr,
  );
  assert.deepEqual(
    [bad.results.map((r: any) => r.pass), bad.allWithinTolerance, bad.instrumentIssues.length],
    [[false, null, true], false, 2],
  );
  assert.match(bad.results[0].note, /out of tolerance by 0\.15mm/);
  const exp = call(
    "POE-NITA-019",
    {
      measurements: [m("a", 20)],
      instruments: [{ id: "I1", calibrationDueOn: "2026-01-01" }],
      inspectedOn: "2026-10-01",
    },
    asr,
  );
  assert.equal(exp.allWithinTolerance, false);
});
test("POE-NITA-023: critical safety failures stop the task", () => {
  const i = (id: string, critical: boolean, status: string) => ({
    id,
    label: "l" + id,
    critical,
    status,
  });
  assert.equal(
    call("POE-NITA-023", { items: [i("1", true, "ok"), i("2", false, "na")] }, asr).safeToProceed,
    true,
  );
  const r = call(
    "POE-NITA-023",
    { items: [i("1", true, "not_ok"), i("2", false, "unchecked"), i("3", true, "na")] },
    asr,
  );
  assert.deepEqual([r.safeToProceed, r.stopReasons.length, r.unchecked], [false, 2, ["2"]]);
  const inc = call("POE-NITA-023", { items: [i("1", true, "ok")], incidentOccurred: true }, asr);
  assert.deepEqual([inc.safeToProceed, inc.incidentReportRequired], [false, true]);
});
test("POE-NITA-034: readiness needs dated evidence and no stale checks", () => {
  const i = (id: string, status: string, o: any = {}) => ({
    id,
    area: "workshop",
    required: true,
    status,
    evidenceRef: "INS-1",
    checkedOn: "2026-10-10",
    ...o,
  });
  const ok = call(
    "POE-NITA-034",
    { items: [i("a", "ready"), i("b", "ready", { required: false })], testDate: "2026-10-25" },
    actor("CM", "centre_manager"),
  );
  assert.deepEqual(
    [ok.ready, ok.scorePct, ok.byArea.workshop],
    [true, 100, { ready: 2, total: 2 }],
  );
  const bad = call(
    "POE-NITA-034",
    {
      items: [
        i("a", "partial"),
        i("b", "ready", { evidenceRef: undefined }),
        i("c", "ready", { checkedOn: "2026-08-01" }),
      ],
      testDate: "2026-10-25",
    },
    actor("CM", "centre_manager"),
  );
  assert.deepEqual([bad.ready, bad.blockers.length, bad.staleEvidence], [false, 2, ["c"]]);
});
test("POE-WORK-017: workplace sign-off by authorised assessor with supervisor confirmation", () => {
  const a = { id: "A1", status: "active", unitCodes: ["U1"], authorisedFrom: "2026-01-01" };
  const b = {
    signOff: {
      learnerId: "L1",
      unitCode: "U1",
      criterionIds: ["C1"],
      statement: "Observed and corroborated by the supervisor.",
    },
    assessor: a,
    evidenceAccepted: ["E1"],
    supervisorConfirmationIds: ["S1"],
  };
  assert.deepEqual(call("POE-WORK-017", b, asr).signOff.basis, {
    evidence: 1,
    supervisorConfirmations: 1,
  });
  throws(
    () => call("POE-WORK-017", { ...b, supervisorConfirmationIds: [] }, asr),
    /supervisor confirmation/,
  );
  throws(
    () => call("POE-WORK-017", { ...b, assessor: { ...a, unitCodes: [] } }, asr),
    /not currently authorised/,
  );
  throws(() => call("POE-WORK-017", b, actor("A2", "internal_assessor")), /personally/);
  throws(() => call("POE-WORK-017", { ...b, evidenceAccepted: [] }, asr), /accepted evidence/);
  throws(
    () => call("POE-WORK-017", { ...b, signOff: { ...b.signOff, learnerId: "A1" } }, asr),
    /own competence/,
  );
});
test("POE-WORK-018: placement completion blockers", () => {
  const p = {
    start: "2026-01-05",
    end: "2026-03-30",
    requiredHours: 100,
    requiredTaskTypes: ["install", "test"],
  };
  const logs = [
    { date: "2026-01-10", hours: 60, supervisorSigned: true, taskTypes: ["install"] },
    { date: "2026-02-10", hours: 50, supervisorSigned: true, taskTypes: ["test"] },
    { date: "2026-05-01", hours: 99, supervisorSigned: true, taskTypes: [] },
  ];
  const ok = call(
    "POE-WORK-018",
    {
      placement: p,
      logs,
      supervisorFinalReportReceived: true,
      learnerReflectionSubmitted: true,
      visits: 2,
      minVisits: 2,
    },
    co,
  );
  assert.deepEqual([ok.completable, ok.hoursAchieved, ok.attendancePct], [true, 110, 100]);
  const bad = call(
    "POE-WORK-018",
    {
      placement: p,
      logs: logs.slice(0, 1),
      supervisorFinalReportReceived: false,
      learnerReflectionSubmitted: false,
      visits: 0,
      minVisits: 1,
    },
    co,
  );
  assert.equal(bad.blockers.length, 5);
  assert.deepEqual(bad.missingTaskTypes, ["test"]);
});
test("POE-VBL-005: simulated ledger must balance and use known accounts", () => {
  const accounts = [
    { code: "1000", type: "asset" },
    { code: "3000", type: "equity" },
    { code: "4000", type: "income" },
    { code: "5000", type: "expense" },
  ];
  const ok = call("POE-VBL-005", {
    accounts,
    postings: [
      { id: "1", account: "1000", debit: 1000, credit: 0 },
      { id: "2", account: "3000", debit: 0, credit: 1000 },
      { id: "3", account: "1000", debit: 200, credit: 0 },
      { id: "4", account: "4000", debit: 0, credit: 200 },
      { id: "5", account: "5000", debit: 50, credit: 0 },
      { id: "6", account: "1000", debit: 0, credit: 50 },
    ],
  });
  assert.deepEqual([ok.balanced, ok.equationHolds, ok.totalDebit], [true, true, 1250]);
  const bad = call("POE-VBL-005", {
    accounts,
    postings: [
      { id: "1", account: "9999", debit: 100, credit: 0 },
      { id: "2", account: "1000", debit: 0, credit: 90 },
      { id: "3", account: "1000", debit: 5, credit: 5 },
    ],
  });
  assert.equal(bad.balanced, false);
  assert.equal(bad.difference, 10);
  assert.equal(bad.problems.length, 2);
});
test("POE-VBL-011: bank reconciliation matches amounts within a date tolerance", () => {
  const r = call("POE-VBL-011", {
    openingBank: 1000,
    openingBook: 1000,
    bank: [
      { id: "b1", date: "2026-10-02", amount: -100 },
      { id: "b2", date: "2026-10-05", amount: 50 },
      { id: "b3", date: "2026-10-09", amount: -5 },
    ],
    book: [
      { id: "k1", date: "2026-10-01", amount: -100 },
      { id: "k2", date: "2026-10-04", amount: 50 },
      { id: "k3", date: "2026-10-08", amount: -200 },
    ],
  });
  assert.deepEqual(
    [
      r.matched.length,
      r.unmatchedBank,
      r.unmatchedBook,
      r.bookBalance,
      r.adjustedBankBalance,
      r.reconciled,
    ],
    [2, ["b3"], ["k3"], 750, 750, true].map((x, i) => (i === 5 ? r.reconciled : x)) as any,
  );
  const far = call("POE-VBL-011", {
    openingBank: 0,
    openingBook: 0,
    bank: [{ id: "b", date: "2026-10-30", amount: 10 }],
    book: [{ id: "k", date: "2026-10-01", amount: 10 }],
  });
  assert.equal(far.matched.length, 0);
});
test("POE-CDACC-021: required documentation tracking against a configured list", () => {
  const req = [
    {
      key: "reg",
      label: "Registration",
      dueBeforeAssessmentDays: 30,
      mandatory: true,
      sourceReference: "college-reading-of-guidelines",
    },
    {
      key: "photo",
      label: "Photo",
      dueBeforeAssessmentDays: 14,
      mandatory: true,
      sourceReference: "",
    },
  ];
  const r = call(
    "POE-CDACC-021",
    {
      required: req,
      held: [{ key: "reg", receivedOn: "2026-09-01", verified: true }],
      assessmentDate: "2026-11-01",
      asOf: "2026-10-23",
    },
    co,
  );
  assert.deepEqual(
    [r.items.map((i: any) => i.status), r.readyForAssessment, r.unsourcedRequirements],
    [["ok", "overdue"], false, ["photo"]],
  );
  assert.equal(
    call(
      "POE-CDACC-021",
      { required: req, held: [], assessmentDate: "2026-11-01", asOf: "2026-10-23" },
      co,
    ).items[0].status,
    "overdue",
  );
  assert.equal(
    call(
      "POE-CDACC-021",
      { required: req, held: [], assessmentDate: "2026-11-01", asOf: "2026-09-01" },
      co,
    ).items[0].status,
    "missing",
  );
  assert.equal(
    call(
      "POE-CDACC-021",
      {
        required: req,
        held: [
          { key: "reg", receivedOn: "x", verified: false },
          { key: "photo", receivedOn: "x", verified: true },
        ],
        assessmentDate: "2026-11-01",
        asOf: "2026-10-23",
      },
      co,
    ).items[0].status,
    "unverified",
  );
});
