import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, ev, cr, throws } from "./helpers";
const stu = actor("L1", "student");
const asr = actor("A1", "internal_assessor");
const ver = actor("V1", "internal_verifier");
const reg = actor("R1", "registrar");
const qa = actor("Q1", "qa_officer");
const co = actor("C1", "programme_coordinator");
test("POE-CDACC-017: index per unit with warnings for missing candidate no and empty units", () => {
  const r = call("POE-CDACC-017", {
    profileId: "cdacc",
    standardVersion: "v1",
    candidate: { unitCodes: ["U1", "U2"] },
    items: [
      { ref: "F001", unitCode: "U1", criterionCodes: ["1.2", "1.1"], kind: "doc" },
      { ref: "F002", unitCode: "U9", criterionCodes: [], kind: "doc" },
    ],
  });
  assert.equal(r.sections[0].rows[0].criteria, "1.1, 1.2");
  assert.equal(r.warnings.length, 3);
});
test("POE-CDACC-026: only verified portfolios export; log has recipient; notes say manual", () => {
  const i = {
    portfolio: { id: "P", state: "verified" },
    manifestSha256: "h",
    recipient: { name: "N", organisation: "O", purpose: "Assessment prep" },
    redactions: [],
    method: "manual_handover",
  };
  const r = call("POE-CDACC-026", i, reg);
  assert.equal(r.logEntry.recipient, "N");
  assert.match(r.notes[0], /MANUAL/);
  throws(
    () => call("POE-CDACC-026", { ...i, portfolio: { id: "P", state: "active" } }, reg),
    /verified/,
  );
  throws(() =>
    call("POE-CDACC-026", { ...i, recipient: { name: "", organisation: "O", purpose: "p" } }, reg),
  );
});
test("POE-CDACC-029: submission reference only with a full confirmation", () => {
  assert.equal(call("POE-CDACC-029", { exportLogId: "x" }, reg).status, "not_submitted");
  assert.equal(
    call(
      "POE-CDACC-029",
      {
        exportLogId: "x",
        confirmation: {
          reference: "REF123",
          confirmedBy: "Officer",
          confirmedAt: "2026-10-01",
          channel: "email",
        },
      },
      reg,
    ).reference,
    "REF123",
  );
  throws(() =>
    call(
      "POE-CDACC-029",
      {
        exportLogId: "x",
        confirmation: { reference: "", confirmedBy: "o", confirmedAt: "d", channel: "c" },
      },
      reg,
    ),
  );
});
test("POE-CDACC-030: refuses unverified claims of direct portal integration", () => {
  throws(
    () => call("POE-CDACC-030", { claim: "Portfolio automatically submitted to CDACC portal" }),
    /no verified/,
  );
  assert.equal(
    call("POE-CDACC-030", { claim: "Pack exported for manual submission to CDACC" }).allowed,
    true,
  );
  assert.equal(
    call("POE-CDACC-030", {
      claim: "Synced with CDACC",
      integrationId: "x",
      approvedIntegrations: ["x"],
    }).allowed,
    true,
  );
});
test("POE-NITA-009: document checklist statuses and booking eligibility", () => {
  const cl = [
    { key: "id", label: "ID", mandatory: true },
    { key: "photo", label: "Photo", mandatory: true, validityDays: 30 },
    { key: "opt", label: "Opt", mandatory: false },
  ];
  const r = call(
    "POE-NITA-009",
    {
      checklist: cl,
      provided: [
        { key: "id", verifiedBy: "R" },
        { key: "photo", verifiedBy: "R", issuedOn: "2026-01-01" },
      ],
      asOf: "2026-10-22",
    },
    reg,
  );
  assert.deepEqual(
    r.items.map((x: any) => x.status),
    ["ok", "stale", "missing"],
  );
  assert.equal(r.eligibleToBook, false);
});
test("POE-NITA-029: reconciles internal vs external results", () => {
  const r = call(
    "POE-NITA-029",
    {
      internal: [
        { candidateRef: "a", trade: "t", outcome: "x" },
        { candidateRef: "b", trade: "t", outcome: "x" },
        { candidateRef: "c", trade: "t", outcome: "x" },
      ],
      external: [
        { candidateRef: "a", trade: "t", outcome: "x" },
        { candidateRef: "b", trade: "t", outcome: "y" },
        { candidateRef: "z", trade: "t", outcome: "x" },
      ],
    },
    reg,
  );
  assert.equal(r.matched, 1);
  assert.equal(r.mismatched[0].candidateRef, "b");
  assert.deepEqual(r.missingExternal, ["c"]);
  assert.deepEqual(r.unexpectedExternal, ["z"]);
});
test("POE-NITA-030: status flow and certificate reference only when supplied", () => {
  assert.equal(
    call("POE-NITA-030", { status: "registered", to: "scheduled" }, reg).status,
    "scheduled",
  );
  throws(
    () => call("POE-NITA-030", { status: "registered", to: "result_verified" }, reg),
    /cannot move/,
  );
  throws(
    () =>
      call("POE-NITA-030", { status: "result_reconciled", to: "certificate_ref_recorded" }, reg),
    /officially issued/,
  );
  assert.equal(
    call(
      "POE-NITA-030",
      { status: "result_reconciled", to: "certificate_ref_recorded", certificateRef: "C-1" },
      reg,
    ).status,
    "certificate_ref_recorded",
  );
});
test("POE-NITA-040: blocks unapproved NITA approval/certification claims", () => {
  throws(
    () => call("POE-NITA-040", { text: "MEASUR is a NITA approved testing centre" }),
    /approval/,
  );
  throws(
    () => call("POE-NITA-040", { text: "LMS result serves as NITA certificate" }),
    /official NITA/,
  );
  assert.equal(call("POE-NITA-040", { text: "Practice results are internal only" }).allowed, true);
  assert.equal(
    call("POE-NITA-040", {
      text: "NITA approved centre",
      approvals: { testingCentreApprovalRef: "REF" },
    }).allowed,
    true,
  );
});
test("POE-WORK-003: placement period validation", () => {
  const r = call(
    "POE-WORK-003",
    { start: "2026-01-05", end: "2026-03-01", employerId: "E", supervisorId: "S", minDays: 30 },
    co,
  );
  assert.equal(r.days, 56);
  assert.equal(r.ok, true);
  assert.equal(
    call(
      "POE-WORK-003",
      {
        start: "2026-01-05",
        end: "2026-01-10",
        employerId: "E",
        supervisorId: "S",
        minDays: 30,
        overlapping: [{ start: "2026-01-01", end: "2026-01-06" }],
      },
      co,
    ).problems.length,
    2,
  );
  throws(() =>
    call("POE-WORK-003", { start: "bad", end: "bad", employerId: "E", supervisorId: "S" }, co),
  );
});
test("POE-WORK-007: aggregates hours, flags invalid and unsigned entries", () => {
  const r = call(
    "POE-WORK-007",
    {
      placement: { start: "2026-01-05", end: "2026-01-30" },
      logs: [
        { date: "2026-01-05", hours: 8, supervisorSigned: true, tasks: [] },
        { date: "2026-01-06", hours: 8, supervisorSigned: false, tasks: [] },
        { date: "2026-01-06", hours: 8, supervisorSigned: true, tasks: [] },
        { date: "2026-02-01", hours: 8, supervisorSigned: true, tasks: [] },
        { date: "2026-01-07", hours: 20, supervisorSigned: true, tasks: [] },
      ],
    },
    stu,
  );
  assert.equal(r.totalHours, 16);
  assert.equal(r.signedHours, 8);
  assert.equal(r.invalid.length, 3);
  assert.equal(r.weeklyHours["2026-01-05"], 16);
});
test("POE-WORK-013: redaction needs employer approval and counts replacements", () => {
  const r = call(
    "POE-WORK-013",
    {
      text: "Acme Ltd paid acme ltd. Client X.",
      terms: ["Acme Ltd", "Client X"],
      approvedBy: "EMP1",
    },
    actor("S1", "attachment_supervisor"),
  );
  assert.equal(r.replacements, 3);
  assert.ok(!/acme/i.test(r.redacted));
  throws(
    () => call("POE-WORK-013", { text: "t", terms: ["t"] }, actor("S1", "attachment_supervisor")),
    /approval/,
  );
});
test("POE-WORK-019: learner/supervisor discrepancies", () => {
  const r = call(
    "POE-WORK-019",
    {
      learner: [
        { date: "1", hours: 8, tasks: ["lathe"] },
        { date: "2", hours: 8, tasks: ["milling"] },
        { date: "3", hours: 8, tasks: [] },
      ],
      supervisor: [
        { date: "1", hours: 6, tasks: ["lathe"] },
        { date: "2", hours: 8, tasks: ["filing"] },
        { date: "4", hours: 8, tasks: [] },
      ],
    },
    asr,
  );
  assert.deepEqual(
    r.map((x: any) => x.type),
    ["hours_differ", "tasks_differ", "missing_supervisor_record", "missing_learner_record"],
  );
});
test("POE-VBL-003: idempotent import, approved kinds only", () => {
  const inc = [
    { activityId: "a1", learnerId: "L", completedAt: "2026-10-01T00:00:00Z", kind: "ledger" },
    { activityId: "a2", learnerId: "L", completedAt: "2026-10-01T00:00:00Z", kind: "game" },
    { activityId: "a3", learnerId: "L", completedAt: "bad", kind: "ledger" },
    { activityId: "a4", learnerId: "L", completedAt: "2026-10-01T00:00:00Z", kind: "ledger" },
  ];
  const r = call(
    "POE-VBL-003",
    { incoming: inc, alreadyIngested: ["vbl:a4:L"], approvedKinds: ["ledger"] },
    co,
  );
  assert.deepEqual(
    r.toIngest.map((x: any) => x.activityId),
    ["a1"],
  );
  assert.deepEqual(r.skippedDuplicates, ["a4"]);
  assert.equal(r.rejected.length, 2);
  const again = call(
    "POE-VBL-003",
    { incoming: inc, alreadyIngested: ["vbl:a4:L", "vbl:a1:L"], approvedKinds: ["ledger"] },
    co,
  );
  assert.equal(again.toIngest.length, 0);
});
test("POE-VBL-015: labels simulated vs workplace and lists simulation-only criteria", () => {
  const r = call("POE-VBL-015", {
    evidence: [
      ev({ id: "A", source: "vbl", criterionIds: ["C1"] }),
      ev({ id: "B", source: "supervisor", criterionIds: ["C2"] }),
      ev({ id: "C", simulated: true, criterionIds: ["C2"] }),
    ],
    criterionIds: ["C1", "C2"],
  });
  assert.equal(r.simulated, 2);
  assert.equal(r.realWorkplace, 1);
  assert.deepEqual(r.simulatedOnlyCriteria, ["C1"]);
});
test("POE-VBL-017: simulation completion never establishes competence", () => {
  assert.equal(
    call("POE-VBL-017", {
      activity: { id: "a", completed: true, requiresDemonstratedCompetence: true },
    }).evidenceStatus,
    "awaiting_assessor_review",
  );
  const r = call("POE-VBL-017", {
    activity: { id: "a", completed: true, requiresDemonstratedCompetence: true },
    assessorReview: { reviewedBy: "A1", outcome: "x", at: "t" },
  });
  assert.equal(r.competenceEstablished, false);
  throws(
    () =>
      call("POE-VBL-017", {
        activity: { id: "a", completed: true, requiresDemonstratedCompetence: true },
        assessorReview: { reviewedBy: "system", outcome: "x", at: "t" },
      }),
    /named assessor/,
  );
});
test("POE-VBL-019: circuit breaker opens, notifies once, probes after cooldown", () => {
  let r = call("POE-VBL-019", { breaker: { state: "closed", failures: 2 }, event: "failure" });
  assert.equal(r.breaker.state, "open");
  assert.equal(r.allowCall, false);
  assert.equal(r.notify, true);
  assert.match(r.userMessage, /unaffected/);
  const again = call("POE-VBL-019", { breaker: r.breaker, event: "failure" });
  assert.equal(again.notify, false);
  const probe = call("POE-VBL-019", {
    breaker: { state: "open", failures: 3, openedAt: "2026-10-22T08:00:00Z" },
    event: "probe",
    cooldownSec: 60,
  });
  assert.equal(probe.breaker.state, "half_open");
  assert.equal(
    call("POE-VBL-019", { breaker: r.breaker, event: "success" }).breaker.state,
    "closed",
  );
});
test("POE-RPL-008: RPL gaps and suggested supplementary actions", () => {
  const r = call(
    "POE-RPL-008",
    {
      criteria: [cr("C1"), cr("C2"), cr("C3")],
      evidence: [
        ev({ criterionIds: ["C1"], kind: "work_sample" }),
        ev({ id: "E2", criterionIds: ["C2"] }),
      ],
      verifiedEvidenceIds: ["E2"],
    },
    actor("RA", "rpl_assessor"),
  );
  assert.deepEqual(
    r.gaps.map((g: any) => g.gapType),
    ["unverified_only", "no_evidence"],
  );
  assert.deepEqual(
    r.supplementaryActions.map((a: any) => a.suggested),
    ["interview", "practical_challenge"],
  );
});
test("POE-RPL-016: eligibility rules and policy reference", () => {
  const rules = {
    minWorkExperienceMonths: 24,
    requiresIdentityVerification: true,
    excludedUnitCodes: ["U9"],
    allowedQualificationIds: ["Q1"],
  };
  const ok = call(
    "POE-RPL-016",
    {
      rules,
      candidate: { workExperienceMonths: 30, identityVerified: true },
      target: { qualificationId: "Q1", unitCodes: ["U1", "U9"] },
      policyRef: "POL-1",
    },
    co,
  );
  assert.equal(ok.eligible, true);
  assert.deepEqual(ok.eligibleUnitCodes, ["U1"]);
  assert.equal(
    call(
      "POE-RPL-016",
      {
        rules,
        candidate: { workExperienceMonths: 6, identityVerified: false },
        target: { qualificationId: "Q2", unitCodes: [] },
        policyRef: "P",
      },
      co,
    ).reasons.length,
    3,
  );
});
test("POE-RPL-017: RPL cannot finalise while external assessment is pending", () => {
  const r = call("POE-RPL-017", {
    rplOutcome: "c",
    units: [
      { unitCode: "U1", externalAssessmentRequired: true, externalAssessmentDone: false },
      { unitCode: "U2", externalAssessmentRequired: true, externalAssessmentDone: true },
    ],
  });
  assert.deepEqual(r.pendingExternal, ["U1"]);
  assert.equal(r.mayRecordFinalOutcome, false);
});
test("POE-RPL-018: RPL evidence summary", () => {
  const r = call(
    "POE-RPL-018",
    {
      declaration: { declaredAt: "d", statement: "s" },
      evidence: [
        { id: "a", kind: "cert", criterionIds: ["1", "2"], verified: true },
        { id: "b", kind: "cert", criterionIds: ["2"], verified: false },
      ],
      criteriaTotal: 4,
      interview: { held: true },
    },
    actor("RA", "rpl_assessor"),
  );
  assert.deepEqual(
    [
      r.summary.criteriaWithEvidence,
      r.summary.verifiedItems,
      r.summary.kinds.cert,
      r.summary.decisionRecorded,
    ],
    [2, 1, 2, false],
  );
});

const items = [{ evidenceId: "E1", sha256: "a", versionNo: 1 }];
test("POE-SUB-010: submission freezes snapshot, issues receipt, owner only", () => {
  const r = call(
    "POE-SUB-010",
    {
      portfolio: {
        id: "POE-2026-ABCDEFGHJK-C",
        learnerId: "L1",
        state: "active",
        assemblyVersion: 1,
      },
      items,
      readinessPassed: true,
    },
    stu,
  );
  assert.equal(r.snapshot.submissionNo, 1);
  assert.match(r.receipt.receiptNo, /^RCPT-/);
  throws(
    () =>
      call(
        "POE-SUB-010",
        {
          portfolio: { id: "P", learnerId: "L2", state: "active", assemblyVersion: 1 },
          items,
          readinessPassed: true,
        },
        stu,
      ),
    /own portfolio/,
  );
  throws(
    () =>
      call(
        "POE-SUB-010",
        {
          portfolio: { id: "P", learnerId: "L1", state: "active", assemblyVersion: 1 },
          items,
          readinessPassed: false,
        },
        stu,
      ),
    /readiness/,
  );
  throws(
    () =>
      call(
        "POE-SUB-010",
        {
          portfolio: { id: "P", learnerId: "L1", state: "draft", assemblyVersion: 1 },
          items,
          readinessPassed: true,
        },
        stu,
      ),
    /active/,
  );
});
test("POE-SUB-014: partial return requires comments and returns portfolio", () => {
  const r = call(
    "POE-SUB-014",
    {
      portfolioState: "under_review",
      items: [
        { evidenceId: "a", decision: "accept" },
        { evidenceId: "b", decision: "return", comment: "Please add photo of finished part" },
      ],
    },
    asr,
  );
  assert.deepEqual([r.returned, r.accepted, r.portfolioNextState], [["b"], ["a"], "returned"]);
  throws(
    () =>
      call(
        "POE-SUB-014",
        { portfolioState: "under_review", items: [{ evidenceId: "b", decision: "reject" }] },
        asr,
      ),
    /comment required/,
  );
});
test("POE-SUB-015: resubmission comparison", () => {
  const r = call("POE-SUB-015", {
    previous: [
      { evidenceId: "a", sha256: "1", folioRef: "F1" },
      { evidenceId: "b", sha256: "2", folioRef: "F2" },
    ],
    current: [
      { evidenceId: "a", sha256: "9", folioRef: "F1" },
      { evidenceId: "c", sha256: "3", folioRef: "F2" },
    ],
  });
  assert.deepEqual([r.added, r.removed, r.changedContent], [["c"], ["b"], ["a"]]);
});
test("POE-SUB-017: overdue and due-soon tracking with extensions", () => {
  const r = call("POE-SUB-017", {
    asOf: "2026-10-22T00:00:00Z",
    items: [
      { portfolioId: "a", dueAt: "2026-10-10T00:00:00Z", state: "active" },
      { portfolioId: "b", dueAt: "2026-10-25T00:00:00Z", state: "active" },
      {
        portfolioId: "c",
        dueAt: "2026-10-10T00:00:00Z",
        state: "active",
        extensionUntil: "2026-12-01T00:00:00Z",
      },
      { portfolioId: "d", dueAt: "2026-10-01T00:00:00Z", state: "submitted" },
    ],
  });
  assert.deepEqual(
    r.map((x: any) => [x.portfolioId, x.status]),
    [
      ["a", "overdue"],
      ["b", "due_soon"],
      ["c", "on_track"],
    ],
  );
});
test("POE-SUB-018: extensions limited, documented, never self-granted", () => {
  const i = {
    currentDue: "2026-10-01",
    requestedUntil: "2026-10-15",
    reason: "Medical leave documented by clinic",
    priorExtensions: 0,
    learnerId: "L1",
  };
  assert.equal(call("POE-SUB-018", i, co).extension.extensionNo, 1);
  throws(() => call("POE-SUB-018", i, actor("L1", "programme_coordinator")), /own extension/);
  throws(() => call("POE-SUB-018", { ...i, priorExtensions: 2 }, co), /maximum/);
  throws(() => call("POE-SUB-018", { ...i, requestedUntil: "2027-01-01" }, co), /permitted length/);
});
test("POE-SUB-024: unauthorised state changes are refused server-side", () => {
  assert.equal(
    call("POE-SUB-024", { from: "active", to: "submitted", ownerId: "L1" }, stu).permitted,
    true,
  );
  throws(
    () => call("POE-SUB-024", { from: "active", to: "submitted", ownerId: "L2" }, stu),
    /owner/,
  );
  throws(() => call("POE-SUB-024", { from: "under_review", to: "verified" }, asr), /role/);
  throws(
    () => call("POE-SUB-024", { from: "draft", to: "archived", ownerId: "x" }, reg),
    /undefined/,
  );
});
test("POE-SUB-002: blocking gaps before submission", () => {
  const r = call("POE-SUB-002", {
    criteria: [cr("C1"), cr("C2")],
    evidence: [ev(), ev({ id: "E2", criterionIds: [], tags: ["quality-warning"] })],
  });
  assert.deepEqual(
    [r.missingRequired, r.unmappedEvidence, r.unreviewedWarnings, r.blocking],
    [["C2"], ["E2"], 1, true],
  );
  assert.equal(call("POE-SUB-002", { criteria: [cr("C1")], evidence: [ev()] }).blocking, false);
});

test("POE-DEC-014: results go to the gradebook as pending with idempotency key", () => {
  const d = {
    unitId: "U",
    learnerId: "L",
    outcome: "competent",
    decisionId: "D1",
    status: "recommended",
  };
  const r = call("POE-DEC-014", { decision: d, approvalRequired: true }, asr);
  assert.equal(r.payload.asPending, true);
  assert.equal(r.idempotencyKey, "poe-dec:D1");
  throws(
    () =>
      call(
        "POE-DEC-014",
        { decision: d, approvalRequired: true, existingPending: ["poe-dec:D1"] },
        asr,
      ),
    /already/,
  );
});
test("POE-DEC-016: recommendations never overwrite official grades", () => {
  assert.equal(
    call("POE-DEC-016", {
      official: null,
      incoming: { outcome: "c", status: "recommended" },
      policy: "gradebook_authoritative",
    }).action,
    "hold_pending",
  );
  throws(
    () =>
      call("POE-DEC-016", {
        official: { outcome: "nyc", recordedAt: "t", recordedBy: "r" },
        incoming: { outcome: "c", status: "final" },
        policy: "gradebook_authoritative",
      }),
    /authoritative/,
  );
  assert.equal(
    call("POE-DEC-016", {
      official: null,
      incoming: { outcome: "c", status: "final" },
      policy: "gradebook_authoritative",
    }).action,
    "write",
  );
  assert.equal(
    call("POE-DEC-016", {
      official: { outcome: "c", recordedAt: "t", recordedBy: "r" },
      incoming: { outcome: "c", status: "final" },
      policy: "gradebook_authoritative",
    }).action,
    "noop",
  );
});
test("POE-DEC-017: reconciliation finds mismatches and gaps", () => {
  const r = call(
    "POE-DEC-017",
    {
      poe: [
        { learnerId: "L1", unitId: "U", outcome: "c", status: "final" },
        { learnerId: "L2", unitId: "U", outcome: "c", status: "final" },
        { learnerId: "L3", unitId: "U", outcome: "c", status: "final" },
        { learnerId: "L4", unitId: "U", outcome: "c", status: "recommended" },
      ],
      gradebook: [
        { learnerId: "L1", unitId: "U", outcome: "c" },
        { learnerId: "L2", unitId: "U", outcome: "nyc" },
        { learnerId: "L9", unitId: "U", outcome: "c" },
      ],
    },
    reg,
  );
  assert.equal(r.consistent, 1);
  assert.equal(r.mismatches.length, 1);
  assert.equal(r.missingInGradebook[0].learnerId, "L3");
  assert.equal(r.missingInPoe[0].learnerId, "L9");
});
test("POE-DEC-020: completeness never issues an award", () => {
  throws(
    () => call("POE-DEC-020", { request: "issue_certificate", portfolioComplete: true }),
    /not an award/,
  );
  assert.equal(
    call("POE-DEC-020", {
      request: "issue_certificate",
      portfolioComplete: true,
      officialAwardRef: "AW-1",
    }).allowed,
    true,
  );
});
test("POE-DEC-012: hash-chained decision history detects tampering", () => {
  let c: any[] = [];
  for (const p of ["a", "b", "c"])
    c = call("POE-DEC-012", { op: "append", chain: c, payload: { p } }, asr).chain;
  assert.equal(call("POE-DEC-012", { op: "verify", chain: c }).valid, true);
  const bad = JSON.parse(JSON.stringify(c));
  bad[1].payload = { p: "x" };
  const v = call("POE-DEC-012", { op: "verify", chain: bad });
  assert.deepEqual([v.valid, v.brokenAt], [false, 2]);
  throws(() => call("POE-DEC-012", { op: "append", chain: [], payload: 1 }, stu), /students/);
});
test("POE-APPEAL-004: deadline calc with weekends, late discretion", () => {
  const r = call("POE-APPEAL-004", {
    decisionNotifiedAt: "2026-10-16T00:00:00Z",
    lodgedAt: "2026-10-30T00:00:00Z",
    windowDays: 5,
    excludeWeekends: true,
  });
  assert.equal(r.deadline.slice(0, 10), "2026-10-23");
  assert.equal(r.withinTime, false);
  assert.equal(
    call("POE-APPEAL-004", {
      decisionNotifiedAt: "2026-10-16T00:00:00Z",
      lodgedAt: "2026-10-30T00:00:00Z",
      windowDays: 5,
      lateReason: "Hospitalised during the window with documents",
    }).needsDiscretion,
    true,
  );
  assert.equal(
    call("POE-APPEAL-004", {
      decisionNotifiedAt: "2026-10-16T00:00:00Z",
      lodgedAt: "2026-10-18T00:00:00Z",
      windowDays: 5,
    }).withinTime,
    true,
  );
});
test("POE-APPEAL-007: excludes conflicted reviewers", () => {
  const base = {
    roles: [],
    assessedLearnerIds: [],
    decidedPortfolioIds: [],
    verifiedPortfolioIds: [],
  };
  const r = call(
    "POE-APPEAL-007",
    {
      candidates: [
        { id: "A1", ...base },
        { id: "V1", ...base },
        { id: "X", ...base, assessedLearnerIds: ["L1"] },
        { id: "Y", ...base, declaredConflicts: ["L1"] },
        { id: "Z", ...base },
      ],
      appeal: {
        learnerId: "L1",
        portfolioId: "P",
        originalAssessorId: "A1",
        originalVerifierId: "V1",
      },
    },
    qa,
  );
  assert.deepEqual(r.eligible, ["Z"]);
  assert.equal(r.excluded.length, 4);
});
test("POE-APPEAL-009: only assigned reviewer records outcome; original preserved", () => {
  const ap = { id: "AP", learnerId: "L1", reviewerId: "Q1", originalDecisionId: "D1" };
  const r = call(
    "POE-APPEAL-009",
    { appeal: ap, outcome: "upheld", findings: "x".repeat(60), reassessmentRecommended: true },
    qa,
  );
  assert.equal(r.record.originalDecisionPreserved, true);
  assert.equal(r.record.nextStep, "reassessment");
  throws(
    () =>
      call(
        "POE-APPEAL-009",
        { appeal: { ...ap, reviewerId: "Other" }, outcome: "dismissed", findings: "x".repeat(60) },
        qa,
      ),
    /assigned/,
  );
  throws(() => call("POE-APPEAL-009", { appeal: ap, outcome: "dismissed", findings: "short" }, qa));
});
