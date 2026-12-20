import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
const stu = actor("L1", "student");
const asr = actor("A1", "internal_assessor");
const co = actor("C1", "programme_coordinator");
const qa = actor("Q1", "qa_officer");
const ver = actor("V1", "internal_verifier");
const reg = actor("R1", "registrar");
const sys = actor("S1", "system_admin");
const adm = actor("AD", "institution_admin");
const sup = actor("SU", "attachment_supervisor");
const ext = actor("EV", "external_verifier");
test("POE-STO-007: derivatives never modify originals and must be an approved kind", () => {
  const pol = { minBytes: 1000, allowedKinds: ["video_transcode", "image_resize"] };
  const f = (mime: string, size = 5000) => ({ mime, sizeBytes: size, isEvidenceOfRecord: true });
  const ok = call(
    "POE-STO-007",
    { file: f("video/mp4"), policy: pol, derivativeKind: "video_transcode" },
    sys,
  );
  assert.deepEqual([ok.allowed, ok.modifiesOriginal, ok.storeAs], [true, false, "derivative"]);
  assert.equal(
    call("POE-STO-007", { file: f("video/mp4"), policy: pol, derivativeKind: "zip" }, sys).allowed,
    false,
  );
  assert.equal(
    call(
      "POE-STO-007",
      { file: f("application/pdf"), policy: pol, derivativeKind: "image_resize" },
      sys,
    ).reason,
    "not an image",
  );
  assert.equal(
    call(
      "POE-STO-007",
      { file: f("video/mp4", 10), policy: pol, derivativeKind: "video_transcode" },
      sys,
    ).allowed,
    false,
  );
  assert.equal(
    call(
      "POE-STO-007",
      { file: f("image/png"), policy: pol, derivativeKind: "video_transcode" },
      sys,
    ).reason,
    "not a video",
  );
});
test("POE-STO-008: package layout is safe, deterministic and de-collides names", () => {
  const e = (id: string, file: string, folio = "F001", unit = "U1") => ({
    evidenceId: id,
    unitCode: unit,
    fileName: file,
    folioRef: folio,
  });
  const r = call(
    "POE-STO-008",
    {
      portfolioRef: "POE-2026-ABC",
      evidence: [
        e("2", "../../etc/passwd"),
        e("1", "weld.pdf", "F001"),
        e("3", "weld.pdf", "F001"),
      ],
      include: { manifest: true, mappings: true, decisions: false, verification: false },
    },
    reg,
  );
  assert.ok(r.files.every((f: any) => !f.path.includes("..") && !f.path.startsWith("/")));
  assert.equal(r.files.filter((f: any) => f.kind === "evidence").length, 3);
  assert.equal(r.collisions.length, 1);
  assert.ok(
    r.files.some((f: any) => f.path === "MANIFEST.json") &&
      r.files.some((f: any) => f.path === "records/mappings.csv") &&
      !r.files.some((f: any) => f.path.includes("decisions")),
  );
  throws(
    () => call("POE-STO-008", { portfolioRef: "../x", evidence: [], include: {} }, reg),
    /unsafe/,
  );
  assert.equal(
    JSON.stringify(
      call(
        "POE-STO-008",
        {
          portfolioRef: "POE-1",
          evidence: [e("1", "a.pdf", "F002"), e("2", "b.pdf", "F001")],
          include: {},
        },
        reg,
      ).files,
    ),
    JSON.stringify(
      call(
        "POE-STO-008",
        {
          portfolioRef: "POE-1",
          evidence: [e("2", "b.pdf", "F001"), e("1", "a.pdf", "F002")],
          include: {},
        },
        reg,
      ).files,
    ),
  );
});
test("POE-STO-014: archival format advice always keeps the original", () => {
  const r = call(
    "POE-STO-014",
    {
      files: [
        {
          id: "a",
          mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        },
        { id: "b", mime: "application/x-cad", proprietary: true },
        { id: "c", mime: "application/x-unknown" },
      ],
    },
    sys,
  );
  assert.deepEqual(
    r.map((x: any) => [x.keepOriginal, x.archivalFormat]),
    [
      [true, "application/pdf"],
      [true, null],
      [true, null],
    ],
  );
  assert.match(r[1].note, /proprietary/);
  assert.match(r[2].note, /document the format/);
});
test("POE-STO-022: archive/restore operations need approval, integrity and no legal hold", () => {
  const b = {
    operation: "archive",
    portfolioIds: ["p1", "p2"],
    reason: "Cohort 2024 retention transfer",
    approvedBy: "R2",
  };
  const r = call("POE-STO-022", b, sys);
  assert.deepEqual([r.entry.count, r.entry.approvedBy], [2, "R2"]);
  throws(() => call("POE-STO-022", { ...b, approvedBy: "S1" }, sys), /different officer/);
  throws(() => call("POE-STO-022", { ...b, legalHoldIds: ["H1"] }, sys), /legal hold/);
  throws(() => call("POE-STO-022", { ...b, operation: "restore" }, sys), /integrity/);
  assert.equal(
    call("POE-STO-022", { ...b, operation: "restore", integrityVerified: true }, sys).entry
      .integrityVerified,
    true,
  );
  throws(() => call("POE-STO-022", { ...b, portfolioIds: [] }, sys));
});
test("POE-STO-024: exports preserve restrictions and strip confidential files by destination", () => {
  const pk = {
    id: "p",
    files: [
      { path: "a.pdf" },
      { path: "emp.pdf", confidential: true },
      { path: "self.pdf", forLearnerOnly: true },
    ],
    accessList: [{ actorId: "x", role: "r", expiresAt: "2027-01-01" }],
    encrypted: true,
    includesAccessManifest: true,
  };
  assert.deepEqual(call("POE-STO-024", { package: pk, destination: "external_verifier" }, qa), {
    acceptable: true,
    problems: [],
    filesToStrip: ["emp.pdf", "self.pdf"],
  });
  assert.deepEqual(call("POE-STO-024", { package: pk, destination: "assessor" }, qa).filesToStrip, [
    "self.pdf",
  ]);
  assert.deepEqual(call("POE-STO-024", { package: pk, destination: "learner" }, qa).filesToStrip, [
    "emp.pdf",
  ]);
  assert.equal(
    call(
      "POE-STO-024",
      {
        package: {
          ...pk,
          encrypted: false,
          includesAccessManifest: false,
          accessList: [{ actorId: "x", role: "r" }],
        },
        destination: "learner",
      },
      qa,
    ).problems.length,
    3,
  );
});
test("POE-AUD-006: metadata change entries shorten long free text", () => {
  const r = call(
    "POE-AUD-006",
    {
      evidenceId: "E1",
      before: { title: "a", description: "x".repeat(100), updatedAt: "1" },
      after: { title: "b", description: "y".repeat(100), updatedAt: "2" },
    },
    stu,
  );
  assert.deepEqual(r.changedFields, ["description", "title"]);
  assert.ok(String(r.entries[0].from).length <= 41);
  assert.equal(
    call("POE-AUD-006", { evidenceId: "E", before: { a: 1 }, after: { a: 1 } }, stu).entries.length,
    0,
  );
});
test("POE-AUD-007: mapping changes and approval need for submitted evidence", () => {
  const r = call(
    "POE-AUD-007",
    { evidenceId: "E", before: ["a", "b"], after: ["b", "c"], evidenceStatus: "submitted" },
    asr,
  );
  assert.deepEqual(
    [r.entries.map((e: any) => [e.criterionId, e.change]), r.requiresApproval],
    [
      [
        ["c", "added"],
        ["a", "removed"],
      ],
      true,
    ],
  );
  assert.equal(
    call(
      "POE-AUD-007",
      {
        evidenceId: "E",
        before: ["a"],
        after: ["b"],
        evidenceStatus: "submitted",
        approvedBy: "V1",
      },
      asr,
    ).requiresApproval,
    false,
  );
  assert.equal(
    call(
      "POE-AUD-007",
      { evidenceId: "E", before: ["a"], after: ["b"], evidenceStatus: "draft" },
      stu,
    ).requiresApproval,
    false,
  );
  assert.equal(
    call(
      "POE-AUD-007",
      { evidenceId: "E", before: ["a"], after: ["a"], evidenceStatus: "submitted" },
      asr,
    ).requiresApproval,
    false,
  );
});
test("POE-AUD-009: verification and moderation decision records", () => {
  const b = {
    kind: "verification",
    subjectId: "P1",
    outcome: "confirmed",
    basis: "Sampled 4 items; all authentic and sufficient.",
  };
  const r = call("POE-AUD-009", b, ver).entry;
  assert.deepEqual([r.immutable, r.participants, r.by], [true, ["V1"], "V1"]);
  throws(() => call("POE-AUD-009", { ...b, kind: "moderation" }, ver), /two participants/);
  assert.equal(
    call("POE-AUD-009", { ...b, kind: "moderation", participants: ["V1", "A1"] }, ver).entry
      .participants.length,
    2,
  );
  throws(() => call("POE-AUD-009", { ...b, basis: "ok" }, ver), /basis/);
});
test("POE-AUD-010: submission/export audit entries have stable-looking event ids and recipient labels", () => {
  const r = call(
    "POE-AUD-010",
    {
      kind: "export",
      portfolioId: "P1",
      contentSha256: "a".repeat(64),
      recipient: { name: "Jane", organisation: "Awarding body" },
      method: "manual_handover",
    },
    reg,
  ).entry;
  assert.deepEqual([r.recipient, r.eventId.length, r.by], ["Jane (Awarding body)", 20, "R1"]);
  assert.equal(
    call(
      "POE-AUD-010",
      { kind: "submission", portfolioId: "P1", contentSha256: "b".repeat(64), versionNo: 2 },
      stu,
    ).entry.recipient,
    undefined,
  );
});
test("POE-AUD-014: decisions must trace to existing, unwithdrawn, hashed evidence in the snapshot", () => {
  const d = (id: string, ev: string[], status = "final") => ({ id, evidenceIds: ev, status });
  const e = (id: string, o: any = {}) => ({ id, status: "accepted", sha256: "h", ...o });
  const r = call(
    "POE-AUD-014",
    {
      decisions: [
        d("d1", ["e1"]),
        d("d2", []),
        d("d3", ["missing"]),
        d("d4", ["e2"]),
        d("d5", ["e3"], "recommended"),
        d("d6", ["e4"]),
      ],
      evidence: [
        e("e1"),
        e("e2", { status: "withdrawn" }),
        e("e3", { status: "withdrawn" }),
        e("e4", { sha256: undefined }),
      ],
      snapshotEvidenceIds: ["e1", "e2", "e3"],
    },
    qa,
  );
  assert.deepEqual(
    [r.orphanedDecisions, r.problems.map((p: any) => p.decisionId), r.traceablePct],
    [["d2"], ["d2", "d3", "d4", "d6", "d6"], 33.3],
  );
});
test("POE-AUD-016: disposal audit entry requires ended retention, approval and no legal hold", () => {
  const d = {
    recordClass: "portfolio",
    recordIds: ["b", "a"],
    retentionEndedOn: "2026-01-01",
    approvedBy: "R2",
    legalHoldIds: [],
    method: "anonymise",
  };
  const r = call("POE-AUD-016", { disposal: d, asOf: "2026-10-24" }, reg).entry;
  assert.deepEqual([r.count, r.idsSha256.length], [2, 64]);
  assert.equal(
    call("POE-AUD-016", { disposal: { ...d, recordIds: ["a", "b"] }, asOf: "2026-10-24" }, reg)
      .entry.idsSha256,
    r.idsSha256,
  );
  throws(
    () =>
      call("POE-AUD-016", { disposal: { ...d, legalHoldIds: ["H1"] }, asOf: "2026-10-24" }, reg),
    /legal hold/,
  );
  throws(
    () =>
      call(
        "POE-AUD-016",
        { disposal: { ...d, retentionEndedOn: "2027-01-01" }, asOf: "2026-10-24" },
        reg,
      ),
    /not ended/,
  );
  throws(
    () => call("POE-AUD-016", { disposal: { ...d, approvedBy: "R1" }, asOf: "2026-10-24" }, reg),
    /different officer/,
  );
});
test("POE-OPS-009: upload failure monitoring", () => {
  const a = (m: number, ok: boolean, k?: string) => ({
    at: `2026-10-24T09:${String(m).padStart(2, "0")}:00Z`,
    ok,
    errorKind: k,
  });
  const attempts = [
    a(1, true),
    a(2, false, "timeout"),
    a(3, false, "timeout"),
    a(4, false, "size"),
    a(5, true),
    a(0, true),
  ];
  const r = call(
    "POE-OPS-009",
    {
      attempts,
      windowMin: 30,
      asOf: "2026-10-24T09:10:00Z",
      alertAtFailurePct: 40,
      minAttempts: 5,
    },
    sys,
  );
  assert.deepEqual(
    [r.attempts, r.failures, r.failurePct, r.alert, r.topErrors[0]],
    [6, 3, 50, true, { kind: "timeout", count: 2 }],
  );
  assert.equal(
    call(
      "POE-OPS-009",
      {
        attempts,
        windowMin: 30,
        asOf: "2026-10-24T09:10:00Z",
        alertAtFailurePct: 40,
        minAttempts: 10,
      },
      sys,
    ).reason,
    "too few attempts to judge",
  );
  assert.equal(
    call(
      "POE-OPS-009",
      {
        attempts,
        windowMin: 5,
        asOf: "2026-10-24T09:10:00Z",
        alertAtFailurePct: 90,
        minAttempts: 1,
      },
      sys,
    ).alert,
    false,
  );
});
test("POE-OPS-023: capacity statements: measured needs evidence, assumptions cannot sound validated", () => {
  assert.equal(
    call(
      "POE-OPS-023",
      {
        statements: [
          { id: "1", text: "Expect about 200 users in term time", kind: "assumption" },
          {
            id: "2",
            text: "p95 upload 2.1s",
            kind: "measured",
            measurementRef: "LT-4",
            measuredOn: "2026-10-01",
            environment: "staging",
          },
        ],
      },
      qa,
    ).valid,
    true,
  );
  const bad = call(
    "POE-OPS-023",
    {
      statements: [
        { id: "1", text: "Validated for 500 concurrent users", kind: "assumption" },
        { id: "2", text: "p95 2s", kind: "measured" },
      ],
    },
    qa,
  );
  assert.deepEqual(
    [bad.valid, bad.problems.length, bad.assumptions, bad.measured],
    [false, 2, 1, 1],
  );
});
test("POE-OPS-024: concurrency claims must not exceed passing load tests", () => {
  const lt = [
    { id: "a", concurrentUsers: 200, passed: true, environment: "staging", runOn: "2026-10-01" },
    { id: "b", concurrentUsers: 1000, passed: false, environment: "staging", runOn: "2026-10-02" },
  ];
  assert.equal(
    call("POE-OPS-024", { claim: "The system supports 200 concurrent users", loadTests: lt })
      .maxValidatedUsers,
    200,
  );
  throws(
    () => call("POE-OPS-024", { claim: "Handles 1,000 concurrent users", loadTests: lt }),
    /highest passing load test \(200/,
  );
  throws(
    () => call("POE-OPS-024", { claim: "Supports 50 simultaneous users", loadTests: [] }),
    /no passing load test/,
  );
  assert.equal(
    call("POE-OPS-024", { claim: "Evidence is stored for 10 years", loadTests: [] }).allowed,
    true,
  );
});
test("POE-ACC-008: upload plan adapts to bandwidth, stability and metered data", () => {
  const slow = call("POE-ACC-008", {
    measuredKbps: 100,
    fileBytes: 20 * 1024 * 1024,
    connectionDrops24h: 5,
  });
  assert.deepEqual([slow.chunkBytes, slow.parallel, slow.advice.length], [256 * 1024, 1, 2]);
  assert.equal(slow.estimatedMinutes, 28);
  const fast = call("POE-ACC-008", { measuredKbps: 20000, fileBytes: 10 * 1024 * 1024 });
  assert.deepEqual([fast.chunkBytes, fast.parallel, fast.advice], [4 * 1024 * 1024, 4, []]);
  assert.ok(
    call("POE-ACC-008", {
      measuredKbps: 3000,
      fileBytes: 80 * 1024 * 1024,
      metered: true,
    }).advice[0].includes("metered"),
  );
});
test("POE-ACC-010: accommodation options must be approved and standard-preserving", () => {
  const o = (key: string, x: any = {}) => ({
    key,
    label: key,
    kind: "extra_time",
    requiresApproval: true,
    alteresStandard: false,
    defaultExtraTimePct: 25,
    maxExtraTimePct: 50,
    ...x,
  });
  assert.equal(
    call("POE-ACC-010", { options: [o("time"), o("scribe", { kind: "scribe" })] }, adm).valid,
    true,
  );
  assert.ok(
    call(
      "POE-ACC-010",
      {
        options: [
          o("a", { alteresStandard: true }),
          o("a"),
          o("b", { requiresApproval: false, maxExtraTimePct: 10 }),
        ],
      },
      adm,
    ).problems.length >= 4,
  );
});
test("POE-ACC-012: alternative formats need approval, an allowed pairing and flag direct-observation criteria", () => {
  const b = {
    request: {
      evidenceKind: "written_report",
      alternativeKind: "oral_recording",
      criterionIds: ["c1", "c2"],
      reason: "Dyslexia - oral evidence agreed",
    },
    approval: { approvedBy: "C1", accommodationRef: "ACC-9" },
    allowedAlternatives: { written_report: ["oral_recording", "annotated_diagrams"] },
    criteriaRequiringDirectObservation: ["c2"],
  };
  assert.deepEqual(call("POE-ACC-012", b, asr), {
    permitted: true,
    reasons: [],
    mustBeAssessorObserved: true,
  });
  assert.equal(call("POE-ACC-012", { ...b, approval: undefined }, asr).permitted, false);
  assert.equal(
    call("POE-ACC-012", { ...b, request: { ...b.request, alternativeKind: "poster" } }, asr)
      .permitted,
    false,
  );
  assert.equal(
    call("POE-ACC-012", { ...b, criteriaRequiringDirectObservation: [] }, asr)
      .mustBeAssessorObserved,
    false,
  );
});
test("POE-ACC-013: adjusted assessments must keep criteria, conditions and critical aspects", () => {
  const s = {
    criterionIds: ["a", "b"],
    conditions: ["direct supervision"],
    criticalAspects: ["isolates supply"],
  };
  assert.equal(
    call(
      "POE-ACC-013",
      { standard: s, adjusted: { ...s, changes: [{ field: "time", description: "+25%" }] } },
      asr,
    ).equivalent,
    true,
  );
  const r = call(
    "POE-ACC-013",
    {
      standard: s,
      adjusted: { criterionIds: ["a"], conditions: [], criticalAspects: [], changes: [] },
    },
    asr,
  );
  assert.deepEqual(
    [r.equivalent, r.dropped],
    [
      false,
      { criteria: ["b"], conditions: ["direct supervision"], criticalAspects: ["isolates supply"] },
    ],
  );
});
test("POE-SUB-011: reviewer assignment with continuity, capacity and conflicts", () => {
  const rv = (id: string, o: any = {}) => ({
    id,
    status: "active",
    qualificationIds: ["Q"],
    open: 0,
    capacity: 5,
    conflictLearnerIds: [],
    ...o,
  });
  const s = (id: string, o: any = {}) => ({
    portfolioId: id,
    learnerId: "L" + id,
    qualificationId: "Q",
    unitCodes: [],
    ...o,
  });
  const r = call(
    "POE-SUB-011",
    {
      submissions: [s("1", { previousAssessorId: "B" }), s("2"), s("3", { qualificationId: "X" })],
      reviewers: [rv("A"), rv("B", { open: 2 }), rv("C", { conflictLearnerIds: ["L2"] })],
    },
    co,
  );
  assert.deepEqual(
    r.assignments.map((a: any) => [a.portfolioId, a.reviewerId, a.reason]),
    [
      ["1", "B", "continuity with previous assessor"],
      ["2", "A", "lowest current workload"],
    ],
  );
  assert.equal(r.unassigned.length, 1);
  assert.equal(
    call(
      "POE-SUB-011",
      {
        submissions: [s("1", { previousAssessorId: "B" })],
        reviewers: [rv("A"), rv("B")],
        preferContinuity: false,
      },
      co,
    ).assignments[0].reviewerId,
    "A",
  );
});
test("POE-SUB-012: queue scoring", () => {
  const r = call(
    "POE-SUB-012",
    {
      items: [
        { id: "a", submittedAt: "2026-10-20", resubmission: false, itemCount: 1 },
        {
          id: "b",
          submittedAt: "2026-10-23",
          dueAt: "2026-10-20",
          resubmission: true,
          itemCount: 1,
        },
        {
          id: "c",
          submittedAt: "2026-10-10",
          resubmission: false,
          itemCount: 1,
          learnerFinalAttempt: true,
        },
      ],
      asOf: "2026-10-24",
    },
    asr,
  );
  assert.deepEqual(
    r.map((x: any) => x.id),
    ["b", "c", "a"],
  );
  assert.deepEqual(r[0].reasons, ["past review deadline", "resubmission"]);
  assert.ok(r[1].reasons.includes("final attempt") && r[1].reasons.includes("waiting over a week"));
});
test("POE-SUB-019: documented submission exceptions", () => {
  const e = (o: any = {}) => ({
    learnerId: "L1",
    kind: "technical_failure",
    reason: "Portal outage on 20 Oct prevented upload; ticket attached.",
    supportingRefs: ["T-1"],
    requestedUntil: "2026-11-01",
    ...o,
  });
  const g = call("POE-SUB-019", { exception: e(), priorExceptions: 0 }, co).record;
  assert.deepEqual([g.granted, g.conditions[0]], [true, "standard of evidence is unchanged"]);
  assert.equal(
    call("POE-SUB-019", { exception: e({ supportingRefs: [] }), priorExceptions: 0 }, co).record
      .granted,
    false,
  );
  assert.equal(
    call("POE-SUB-019", { exception: e(), priorExceptions: 2 }, co).record.granted,
    false,
  );
  throws(
    () =>
      call(
        "POE-SUB-019",
        { exception: e(), priorExceptions: 0 },
        actor("L1", "programme_coordinator"),
      ),
    /own exception/,
  );
  throws(() => call("POE-SUB-019", { exception: e({ reason: "short" }), priorExceptions: 0 }, co));
});
test("POE-SUB-022: unresolved remediation per portfolio", () => {
  const a = (id: string, status: string, due: string, source = "assessor") => ({
    id,
    status,
    dueOn: due,
    source,
  });
  const r = call(
    "POE-SUB-022",
    {
      portfolios: [
        {
          id: "p1",
          learnerId: "L1",
          actions: [a("1", "open", "2026-10-01"), a("2", "in_progress", "2026-12-01", "verifier")],
        },
        { id: "p2", learnerId: "L2", actions: [a("3", "done", "2026-10-01")] },
        { id: "p3", learnerId: "L3", actions: [a("4", "open", "2026-10-20", "readiness")] },
      ],
      asOf: "2026-10-24",
    },
    qa,
  );
  assert.deepEqual(
    [
      r.totalOpen,
      r.blocking.map((b: any) => [b.portfolioId, b.open, b.overdue]),
      r.clearPortfolios,
    ],
    [
      3,
      [
        ["p1", 2, 1],
        ["p3", 1, 1],
      ],
      ["p2"],
    ],
  );
  assert.deepEqual(r.blocking[0].sources, ["assessor", "verifier"]);
});
test("POE-WORK-004: supervisor details and employer approval", () => {
  const s = {
    name: "Mary Atieno",
    title: "Workshop Manager",
    employerId: "E1",
    email: "mary@e1.co.ke",
    yearsInRole: 6,
  };
  const e = { id: "E1", approved: true, approvalRef: "EMP-7" };
  assert.equal(call("POE-WORK-004", { supervisor: s, employer: e }, co).valid, true);
  assert.equal(
    call(
      "POE-WORK-004",
      {
        supervisor: { ...s, name: "Mary", email: undefined, yearsInRole: 0 },
        employer: { ...e, approved: false },
      },
      co,
    ).problems.length,
    4,
  );
  assert.equal(
    call("POE-WORK-004", { supervisor: { ...s, employerId: "E2" }, employer: e }, co).valid,
    false,
  );
  assert.equal(
    call(
      "POE-WORK-004",
      {
        supervisor: {
          ...s,
          yearsInRole: 0,
          qualificationsSummary: "Trade test Grade I and 10 years",
        },
        employer: e,
      },
      co,
    ).valid,
    true,
  );
});
test("POE-WORK-005: supervisor authorisation validity by date, scope, placement and revocation", () => {
  const a = {
    supervisorId: "S",
    placementId: "P1",
    authorisedBy: "C1",
    authorisedOn: "2026-01-01",
    validFrom: "2026-01-05",
    validTo: "2026-06-30",
    scope: ["observe", "sign_log"],
  };
  const act = (o: any = {}) => ({
    onDate: "2026-03-01",
    scopeNeeded: "sign_log",
    placementId: "P1",
    ...o,
  });
  assert.equal(call("POE-WORK-005", { authorisation: a, action: act() }, sup).permitted, true);
  assert.equal(
    call("POE-WORK-005", { authorisation: a, action: act({ onDate: "2026-08-01" }) }, sup)
      .permitted,
    false,
  );
  assert.equal(
    call("POE-WORK-005", { authorisation: a, action: act({ scopeNeeded: "rate_competence" }) }, sup)
      .permitted,
    false,
  );
  assert.equal(
    call("POE-WORK-005", { authorisation: a, action: act({ placementId: "P2" }) }, sup).permitted,
    false,
  );
  assert.equal(
    call("POE-WORK-005", { authorisation: { ...a, revokedOn: "2026-02-01" }, action: act() }, sup)
      .reasons[0],
    "authorisation revoked",
  );
  assert.equal(
    call(
      "POE-WORK-005",
      { authorisation: { ...a, authorisedOn: "2026-02-01" }, action: act() },
      sup,
    ).permitted,
    false,
  );
});
test("POE-WORK-014: workplace visits scheduling and coverage", () => {
  const pl = [
    { learnerId: "L1", employerId: "E1", start: "2026-01-05", end: "2026-03-30" },
    { learnerId: "L2", employerId: "E2", start: "2026-01-05", end: "2026-03-30" },
  ];
  const v = (id: string, o: any = {}) => ({
    id,
    assessorId: "A1",
    employerId: "E1",
    date: "2026-02-10",
    startTime: "09:00",
    durationMin: 60,
    learnerIds: ["L1"],
    ...o,
  });
  const r = call(
    "POE-WORK-014",
    {
      visits: [
        v("1"),
        v("2", { startTime: "09:30" }),
        v("3", { learnerIds: ["L2"], date: "2026-05-01" }),
      ],
      placements: pl,
      minVisitsPerPlacement: 1,
      intervalMaxDays: 30,
    },
    co,
  );
  assert.ok(
    r.problems.some((p: string) => /double-booked/.test(p)) &&
      r.problems.some((p: string) => /not placed at/.test(p)) &&
      r.problems.some((p: string) => /exceeds 30/.test(p)),
  );
  assert.deepEqual(
    call("POE-WORK-014", { visits: [v("1")], placements: pl, minVisitsPerPlacement: 1 }, co)
      .learnersBelowMinimum,
    ["L2"],
  );
  assert.equal(r.longestGapDays.L1, 48);
  assert.deepEqual(
    call("POE-WORK-014", { visits: [v("1")], placements: [pl[0]], minVisitsPerPlacement: 1 }, co)
      .problems,
    [],
  );
});
test("POE-WORK-016: workplace task types suggest criteria; only supervisor-confirmed work counts", () => {
  const r = call(
    "POE-WORK-016",
    {
      workplaceEvidence: [
        { id: "a", date: "x", taskTypes: ["install", "mystery"], supervisorConfirmed: true },
        { id: "b", date: "x", taskTypes: ["test"], supervisorConfirmed: false },
      ],
      taskTypeToCriteria: { install: ["c1", "c9"], test: ["c2"] },
      unitCriterionIds: ["c1", "c2", "c3"],
    },
    stu,
  );
  assert.deepEqual(
    [
      r.suggested,
      r.unmappableTaskTypes,
      r.criteriaStillWithoutWorkplaceEvidence,
      r.requiresSupervisorConfirmation,
    ],
    [
      [
        { evidenceId: "a", criterionIds: ["c1"] },
        { evidenceId: "b", criterionIds: ["c2"] },
      ],
      ["mystery"],
      ["c2", "c3"],
      ["b"],
    ],
  );
});
test("POE-VBL-002: VBL activity links need approval, valid criteria and assessor review", () => {
  const crit = [
    { id: "a", code: "1.1", required: true },
    { id: "b", code: "1.2", required: true },
  ];
  const l = (o: any = {}) => ({
    activityKind: "ledger",
    criterionIds: ["a"],
    approvedBy: "Q",
    requiresAssessorReview: true,
    ...o,
  });
  const ok = call("POE-VBL-002", { links: [l()], criteria: crit }, qa);
  assert.deepEqual(
    [ok.valid, ok.unlinkedRequiredCriteria, ok.criteriaOnlyEvidencedBySimulation],
    [true, ["1.2"], ["1.1"]],
  );
  assert.equal(
    call(
      "POE-VBL-002",
      {
        links: [l({ approvedBy: undefined, criterionIds: ["zz"], requiresAssessorReview: false })],
        criteria: crit,
      },
      qa,
    ).problems.length,
    3,
  );
});
test("POE-VBL-010: inventory exercise integrity", () => {
  const i = (sku: string, o: any = {}) => ({
    sku,
    opening: 10,
    purchases: 5,
    issues: 3,
    closing: 12,
    unitCost: 2,
    ...o,
  });
  const ok = call("POE-VBL-010", {
    items: [i("A")],
    orders: [{ id: "o1", sku: "A", qtyOrdered: 5, qtyReceived: 5 }],
  });
  assert.deepEqual([ok.consistent, ok.closingValue], [true, 24]);
  const bad = call("POE-VBL-010", {
    items: [i("A", { closing: 13 }), i("B", { opening: 1, purchases: 0, issues: 3, closing: -2 })],
    orders: [{ id: "o1", sku: "A", qtyOrdered: 6, qtyReceived: 4 }],
  });
  assert.equal(bad.consistent, false);
  assert.equal(bad.problems.length, 3);
  assert.deepEqual(bad.orderVariances, [{ id: "o1", ordered: 6, received: 4 }]);
});
test("POE-VBL-013: source activity identity", () => {
  const s = {
    system: "vbl",
    activityId: "ACT-00123",
    learnerId: "L1",
    completedAt: "2026-10-01T10:00:00Z",
    version: "2",
  };
  assert.deepEqual(
    call("POE-VBL-013", { source: s, idPattern: "^ACT-\\d{5}$", knownSystems: ["vbl"] }),
    { valid: true, problems: [], canonicalId: "vbl:ACT-00123:L1@2" },
  );
  assert.equal(
    call("POE-VBL-013", {
      source: { ...s, system: "x", activityId: "bad", completedAt: "nope" },
      idPattern: "^ACT-\\d{5}$",
      knownSystems: ["vbl"],
    }).problems.length,
    3,
  );
});
test("POE-VBL-018: VBL export bundle ingestion rules", () => {
  const items = [
    { activityId: "a1", payloadSha256: "h1", completedAt: "2026-10-01", kind: "ledger" },
    { activityId: "a2", payloadSha256: "h2", completedAt: "2026-10-01", kind: "game" },
    { activityId: "a3", payloadSha256: "h3", completedAt: "2026-12-01", kind: "ledger" },
    { activityId: "a4", payloadSha256: "h4", completedAt: "2026-10-01", kind: "ledger" },
  ];
  const r = call(
    "POE-VBL-018",
    {
      bundle: { learnerId: "L1", items, exportedAt: "2026-10-24", exportedBy: "sys" },
      approvedKinds: ["ledger"],
      alreadyIngested: ["vbl:a4:L1"],
    },
    sys,
  );
  assert.deepEqual(
    [
      r.acceptable.map((a: any) => a.idempotencyKey),
      r.rejected.map((x: any) => x.reason),
      r.bundleHashOk,
    ],
    [
      ["vbl:a1:L1"],
      ["kind not approved", "completed after the export time", "already ingested"],
      null,
    ],
  );
});
test("POE-ASMT-003: assessment context and supervision rules", () => {
  const c = (o: any = {}) => ({
    unitCode: "U1",
    setting: "workshop",
    purpose: "summative",
    scenario: "Learner installs and tests a socket circuit in workshop two.",
    resourcesProvided: ["tools"],
    supervision: "direct",
    durationMin: 120,
    conditionsFromStandard: ["live panel"],
    conditionsMet: ["live panel"],
    ...o,
  });
  assert.equal(call("POE-ASMT-003", { context: c() }, asr).valid, true);
  const bad = call(
    "POE-ASMT-003",
    { context: c({ supervision: "remote", conditionsMet: [], scenario: "short" }) },
    asr,
  );
  assert.equal(bad.problems.length, 3);
  assert.deepEqual(bad.unmetConditions, ["live panel"]);
  assert.equal(
    call("POE-ASMT-003", { context: c({ purpose: "formative", supervision: "remote" }) }, asr)
      .valid,
    true,
  );
  assert.equal(
    call("POE-ASMT-003", { context: c({ setting: "simulation", purpose: "rpl" }) }, asr).valid,
    false,
  );
});
test("POE-ASMT-004: learner instructions completeness and readability", () => {
  const i = (o: any = {}) => ({
    taskTitle: "Socket circuit",
    whatToDo:
      "Install the socket circuit as shown in the drawing. Test it and record your readings. Submit photos of each stage of the work.",
    whatToSubmit: ["photos", "test sheet"],
    assessedCriteria: ["1.1"],
    timeAllowedMin: 120,
    resourcesAllowed: ["drawing"],
    aiPolicy: "prohibited",
    reassessmentInfo: "You may reassess twice after remediation",
    adjustmentsInfo: "Ask the coordinator for adjustments",
    ...o,
  });
  assert.equal(call("POE-ASMT-004", { instructions: i() }, asr).valid, true);
  const bad = call(
    "POE-ASMT-004",
    {
      instructions: i({
        whatToDo: Array(40).fill("word").join(" ") + ".",
        whatToSubmit: [],
        assessedCriteria: [],
        reassessmentInfo: "",
        adjustmentsInfo: "",
      }),
    },
    asr,
  );
  assert.ok(bad.problems.length >= 5);
  assert.equal(bad.readabilityWordsPerSentence, 40);
});
test("POE-ASMT-005: assessor guide needs indicators for every criterion and is confidential", () => {
  const g = (o: any = {}) => ({
    taskId: "t",
    evidenceToLookFor: [
      { criterionId: "a", indicators: ["isolates supply"] },
      { criterionId: "b", indicators: ["labels circuits"] },
    ],
    criticalAspects: ["isolation"],
    confidentialMarked: true,
    safetyBriefing: "Brief the learner on lock-out tag-out before starting.",
    ...o,
  });
  assert.equal(call("POE-ASMT-005", { guide: g(), criterionIds: ["a", "b"] }, asr).valid, true);
  const bad = call(
    "POE-ASMT-005",
    {
      guide: g({
        confidentialMarked: false,
        criticalAspects: [],
        safetyBriefing: "x",
        benchmarkAnswers: [{ questionId: "q", points: ["one"] }],
      }),
      criterionIds: ["a", "b", "c"],
    },
    asr,
  );
  assert.deepEqual(bad.criteriaWithoutIndicators, ["c"]);
  assert.equal(bad.problems.length, 5);
});
test("POE-ASMT-015: third-party report rules; never determines competence", () => {
  const r = (o: any = {}) => ({
    authorName: "J K",
    authorRole: "Manager",
    relationshipToLearner: "employer",
    contact: "j@x.co",
    contactVerified: true,
    periodObserved: { from: "2026-01-01", to: "2026-02-01" },
    criteriaAddressed: ["a"],
    narrative: Array(45).fill("word").join(" "),
    declaration: true,
    ...o,
  });
  const ok = call("POE-ASMT-015", { report: r(), learnerId: "L1" }, asr);
  assert.deepEqual(
    [ok.usable, ok.mayDetermineCompetence, ok.weight],
    [true, false, "corroborating"],
  );
  assert.equal(
    call(
      "POE-ASMT-015",
      {
        report: r({
          relationshipToLearner: "Mother",
          contactVerified: false,
          declaration: false,
          structuredRatings: [{ criterionId: "zz", rating: "observed_fully" }],
        }),
        learnerId: "L1",
      },
      asr,
    ).problems.length,
    4,
  );
});
test("POE-ASMT-029: oral question bank quality and coverage", () => {
  const q = (id: string, c: string, o: any = {}) => ({
    id,
    criterionId: c,
    text: "Explain why the supply is isolated first?",
    type: "open",
    modelAnswerPoints: ["p1", "p2"],
    ...o,
  });
  const r = call(
    "POE-ASMT-029",
    {
      questions: [
        q("1", "a"),
        q("2", "b", {
          text: "Do you understand lock-out",
          type: "closed",
          modelAnswerPoints: ["p"],
        }),
        q("3", "zz"),
      ],
      criterionIds: ["a", "b", "c"],
    },
    asr,
  );
  assert.deepEqual(
    [r.problems.map((p: any) => p.issue).length, r.uncoveredCriteria, r.openQuestionPct],
    [4, ["c"], 66.7],
  );
  assert.deepEqual(
    call("POE-ASMT-029", { questions: [q("1", "a")], criterionIds: ["a"] }, asr).problems,
    [],
  );
});
test("POE-VER-008: verification criteria cover all dimensions; approval is separate", () => {
  const c = (id: string, dimension: string) => ({
    id,
    text: "Check the item carefully",
    dimension,
    method: "cross_check",
    evidenceNeeded: "original record",
  });
  const all = ["authenticity", "validity", "currency", "sufficiency", "consistency"].map((d, i) =>
    c("c" + i, d),
  );
  assert.deepEqual(call("POE-VER-008", { criteria: all, versionLabel: "v1" }, qa), {
    valid: true,
    problems: [],
    approved: false,
  });
  assert.equal(
    call("POE-VER-008", { criteria: all, versionLabel: "v1", approvedBy: "Q9" }, qa).approved,
    true,
  );
  assert.ok(
    call(
      "POE-VER-008",
      { criteria: [c("x", "validity"), c("x", "currency")], versionLabel: "v" },
      qa,
    ).problems.length >= 4,
  );
});
test("POE-VER-011: findings are recorded by the verifier with cited basis, separate from outcomes", () => {
  const f = {
    subjectKind: "evidence",
    subjectId: "E1",
    category: "sufficiency",
    severity: "major",
    description: "Only one photo supports criteria 1.2 and 1.3; need an observation.",
    evidenceRefs: ["E1"],
  };
  const r = call("POE-VER-011", { finding: f, verifierId: "V1" }, ver).record;
  assert.deepEqual([r.status, r.separateFromOutcome, r.recordedBy], ["open", true, "V1"]);
  throws(
    () => call("POE-VER-011", { finding: f, verifierId: "V2" }, ver),
    /recorded by the verifier/,
  );
  throws(
    () => call("POE-VER-011", { finding: { ...f, evidenceRefs: [] }, verifierId: "V1" }, ver),
    /based on/,
  );
  throws(() =>
    call("POE-VER-011", { finding: { ...f, description: "bad" }, verifierId: "V1" }, ver),
  );
});
test("POE-VER-019: dispute escalation routing", () => {
  const policy = {
    levels: [
      { level: "moderation", handler: "verifier", maxDays: 10 },
      { level: "qa_review", handler: "qa_officer", maxDays: 20 },
      { level: "institutional_panel", handler: "panel", maxDays: 30 },
    ],
    allegationHandler: "formal_procedure_officer",
  };
  const d = (o: any = {}) => ({
    raisedBy: "assessor",
    daysOpen: 3,
    priorEscalations: 0,
    involvesAllegation: false,
    outcomeAtStake: "competence",
    ...o,
  });
  assert.deepEqual(call("POE-VER-019", { dispute: d(), policy }, ver), {
    level: "moderation",
    handler: "verifier",
    reason: "current level: moderation",
    overdue: false,
  });
  const over = call("POE-VER-019", { dispute: d({ daysOpen: 12 }), policy }, ver);
  assert.deepEqual([over.level, over.overdue], ["qa_review", true]);
  assert.equal(
    call("POE-VER-019", { dispute: d({ priorEscalations: 5, daysOpen: 99 }), policy }, ver).level,
    "institutional_panel",
  );
  assert.equal(
    call("POE-VER-019", { dispute: d({ involvesAllegation: true }), policy }, ver).handler,
    "formal_procedure_officer",
  );
});
test("POE-VER-023: external verifier access is scoped, time-boxed and read-only unless granted", () => {
  const g = {
    verifierId: "EV",
    bodyId: "B",
    scopePortfolioIds: ["P1"],
    scopeUnits: ["U1"],
    validFrom: "2026-10-01",
    validTo: "2026-11-30",
    readOnly: true,
    reference: "EXT-1",
    allowDownload: false,
  };
  const r = (o: any = {}) => ({
    portfolioId: "P1",
    unitCode: "U1",
    action: "view",
    onDate: "2026-10-24",
    ...o,
  });
  assert.equal(call("POE-VER-023", { grant: g, request: r() }, ext).variant, "view_only");
  throws(() => call("POE-VER-023", { grant: g, request: r({ portfolioId: "P2" }) }, ext), /scope/);
  throws(() => call("POE-VER-023", { grant: g, request: r({ unitCode: "U2" }) }, ext), /unit/);
  throws(
    () => call("POE-VER-023", { grant: g, request: r({ onDate: "2027-01-01" }) }, ext),
    /period/,
  );
  throws(
    () => call("POE-VER-023", { grant: g, request: r({ action: "annotate" }) }, ext),
    /read-only/,
  );
  throws(
    () => call("POE-VER-023", { grant: g, request: r({ action: "download" }) }, ext),
    /download/,
  );
  throws(
    () => call("POE-VER-023", { grant: { ...g, revokedOn: "2026-10-10" }, request: r() }, ext),
    /revoked/,
  );
  throws(
    () => call("POE-VER-023", { grant: g, request: r() }, actor("EV2", "external_verifier")),
    /another verifier/,
  );
  assert.equal(
    call(
      "POE-VER-023",
      { grant: { ...g, allowDownload: true }, request: r({ action: "download" }) },
      ext,
    ).variant,
    "redacted_pack",
  );
});
test("POE-EVID-002: image sequences: order, resolution, alt text and gaps", () => {
  const i = (n: number, o: any = {}) => ({
    id: "i" + n,
    capturedAt: `2026-10-24T09:${String(n * 10).padStart(2, "0")}:00Z`,
    mime: "image/jpeg",
    widthPx: 1280,
    heightPx: 960,
    altText: "Learner tightening a terminal screw",
    sequenceNo: n,
    ...o,
  });
  const ok = call("POE-EVID-002", { images: [i(2), i(1), i(3)], expectedSteps: 3 }, stu);
  assert.deepEqual([ok.valid, ok.orderedIds, ok.spanMinutes], [true, ["i1", "i2", "i3"], 20]);
  const bad = call(
    "POE-EVID-002",
    {
      images: [
        i(1),
        i(3, { mime: "image/gif", widthPx: 100, altText: "" }),
        i(4, { capturedAt: "2026-10-24T05:00:00Z" }),
      ],
      expectedSteps: 5,
      maxGapMinutes: 15,
    },
    stu,
  );
  assert.ok(bad.problems.length >= 6);
});
test("POE-EVID-003: video rules", () => {
  const v = (o: any = {}) => ({
    mime: "video/mp4",
    durationSec: 120,
    sizeBytes: 30e6,
    hasAudio: true,
    captionsProvided: true,
    transcriptProvided: false,
    showsLearnerPerforming: true,
    recordedOn: "2026-10-01",
    ...o,
  });
  const rules = { maxDurationSec: 600, maxBytes: 100e6, minDurationSec: 30 };
  assert.deepEqual(
    [
      call("POE-EVID-003", { video: v(), rules }, stu).valid,
      call("POE-EVID-003", { video: v(), rules }, stu).bitrateKbps,
    ],
    [true, 2000],
  );
  assert.equal(
    call(
      "POE-EVID-003",
      {
        video: v({
          mime: "video/avi",
          durationSec: 10,
          sizeBytes: 5e8,
          captionsProvided: false,
          showsLearnerPerforming: false,
        }),
        rules,
      },
      stu,
    ).problems.length,
    5,
  );
  assert.match(
    call("POE-EVID-003", { video: v({ durationSec: 1200 }), rules }, stu).problems[0],
    /too long/,
  );
});
test("POE-EVID-004: audio rules incl. consent and transcript plausibility", () => {
  const a = (o: any = {}) => ({
    mime: "audio/mpeg",
    durationSec: 60,
    sizeBytes: 1e6,
    transcript: Array(100).fill("word").join(" "),
    speakers: [
      { label: "Learner", role: "learner", consentRecorded: true },
      { label: "Customer", role: "customer", consentRecorded: true },
    ],
    recordedOn: "2026-10-01",
    ...o,
  });
  assert.deepEqual(
    [
      call("POE-EVID-004", { audio: a() }, stu).valid,
      call("POE-EVID-004", { audio: a() }, stu).transcriptWordsPerMinute,
    ],
    [true, 100],
  );
  assert.equal(
    call(
      "POE-EVID-004",
      {
        audio: a({
          speakers: [{ label: "X", role: "customer", consentRecorded: false }],
          transcript: "",
        }),
      },
      stu,
    ).problems.length,
    3,
  );
  assert.match(
    call(
      "POE-EVID-004",
      {
        audio: a({
          transcript: "one two three four five six seven eight nine ten",
          durationSec: 600,
        }),
      },
      stu,
    ).problems[0],
    /implausible/,
  );
});
test("POE-EVID-005: structured data: columns, types, formula-like cells and summaries", () => {
  const cols = [
    { name: "item", type: "text" },
    { name: "qty", type: "number" },
    { name: "date", type: "date" },
  ];
  const ok = call(
    "POE-EVID-005",
    { csv: "item,qty,date\nbolt,10,2026-01-02\nnut,5,2026-01-03\n", expectedColumns: cols },
    stu,
  );
  assert.deepEqual(
    [ok.valid, ok.rowCount, ok.numericSummary.qty],
    [true, 2, { min: 5, max: 10, sum: 15 }],
  );
  const bad = call("POE-EVID-005", { csv: "item,qty\n=SUM(A1),x\n", expectedColumns: cols }, stu);
  assert.equal(bad.valid, false);
  assert.equal(bad.formulaLikeCells, 1);
  assert.ok(bad.problems.some((p: string) => /missing column date/.test(p)));
  throws(() => call("POE-EVID-005", { csv: "", expectedColumns: cols }, stu));
});
test("POE-EVID-006: archives: path traversal, executables, ratio, duplicates", () => {
  const lim = { maxFiles: 10, maxTotalBytes: 1e6, maxRatio: 50 };
  assert.equal(
    call(
      "POE-EVID-006",
      {
        entries: [
          { path: "src/main.py", sizeBytes: 1000 },
          { path: "README.md", sizeBytes: 100 },
        ],
        limits: lim,
      },
      stu,
    ).safe,
    true,
  );
  const bad = call(
    "POE-EVID-006",
    {
      entries: [
        { path: "../../x.txt", sizeBytes: 1 },
        { path: "run.exe", sizeBytes: 1 },
        { path: "bomb.txt", sizeBytes: 1e6, compressedBytes: 100 },
        { path: "A.txt", sizeBytes: 1 },
        { path: "a.txt", sizeBytes: 1 },
      ],
      limits: { ...lim, maxFiles: 3, maxTotalBytes: 100 },
    },
    stu,
  );
  assert.equal(bad.safe, false);
  assert.equal(bad.problems.length, 6);
  assert.equal(bad.fileCount, 5);
});
test("POE-EVID-022: workplace log entry rules", () => {
  const e = (o: any = {}) => ({
    date: "2026-02-10",
    startTime: "08:00",
    endTime: "16:30",
    tasks: [
      { description: "Terminated cables in the distribution board", skillsUsed: ["termination"] },
    ],
    supervisorSigned: true,
    enteredOn: "2026-02-11",
    ...o,
  });
  const pl = { start: "2026-01-05", end: "2026-03-30" };
  const ok = call("POE-EVID-022", { entry: e(), placement: pl }, stu);
  assert.deepEqual([ok.valid, ok.hours, ok.late], [true, 8.5, false]);
  assert.equal(
    call(
      "POE-EVID-022",
      {
        entry: e({
          date: "2026-05-01",
          endTime: "07:00",
          tasks: [{ description: "short", skillsUsed: [] }],
          enteredOn: "2026-04-01",
        }),
        placement: pl,
      },
      stu,
    ).problems.length,
    5,
  );
  assert.equal(
    call("POE-EVID-022", { entry: e({ enteredOn: "2026-02-25" }), placement: pl }, stu).late,
    true,
  );
});
test("POE-MAP-004: learning outcomes need action verbs and cover every unit", () => {
  const o = (id: string, unitId: string, text: string) => ({ id, unitId, text });
  const ok = call(
    "POE-MAP-004",
    {
      outcomes: [
        o("1", "U1", "Install a socket circuit to specification"),
        o("2", "U2", "Explain the purpose of earthing systems"),
      ],
      unitIds: ["U1", "U2"],
    },
    co,
  );
  assert.deepEqual([ok.valid, ok.perUnit], [true, { U1: 1, U2: 1 }]);
  assert.ok(
    call(
      "POE-MAP-004",
      {
        outcomes: [o("1", "U1", "Knows about circuits and wiring things"), o("1", "U9", "Wire")],
        unitIds: ["U1", "U2"],
      },
      co,
    ).problems.length >= 5,
  );
});
test("POE-MAP-006: elements ordered per unit with criteria", () => {
  const e = (code: string, unitId: string, order: number) => ({ code, unitId, title: "t", order });
  assert.equal(
    call(
      "POE-MAP-006",
      {
        elements: [e("1", "U1", 1), e("2", "U1", 2)],
        unitIds: ["U1"],
        criteriaCountByElement: { 1: 2, 2: 1 },
      },
      co,
    ).valid,
    true,
  );
  assert.ok(
    call(
      "POE-MAP-006",
      {
        elements: [e("1", "U1", 2), e("1", "U1", 3), e("3", "U9", 1)],
        unitIds: ["U1", "U2"],
        criteriaCountByElement: { 1: 1 },
      },
      co,
    ).problems.length >= 6,
  );
});
test("POE-MAP-010: critical aspects link to unit criteria that are actually assessed", () => {
  const a = (id: string, o: any = {}) => ({
    id,
    unitId: "U1",
    text: "t",
    criterionIds: ["c1"],
    ...o,
  });
  const r = call(
    "POE-MAP-010",
    {
      criticalAspects: [
        a("a1", { safetyRelated: true }),
        a("a2", { criterionIds: ["c2"] }),
        a("a3", { criterionIds: [] }),
        a("a4", { criterionIds: ["c3", "zz"] }),
      ],
      criteria: [
        { id: "c1", unitId: "U1" },
        { id: "c2", unitId: "U1" },
        { id: "c3", unitId: "U2" },
      ],
      assessmentTasks: [{ id: "t", criterionIds: ["c1"] }],
    },
    co,
  );
  assert.deepEqual(
    [r.problems.length, r.aspectsNotAssessed, r.safetyAspects],
    [3, ["a2", "a4"], ["a1"]],
  );
});
test("POE-MAP-011: planned context vs required conditions", () => {
  const c = (id: string, type: string, text: string, mandatory = true) => ({
    id,
    unitId: "U1",
    text,
    type,
    mandatory,
  });
  const ctx = {
    unitId: "U1",
    setting: "workshop",
    resources: ["multimeter", "lock-out kit"],
    supervision: "direct",
    timeAllowedMin: 90,
  };
  assert.deepEqual(
    call(
      "POE-MAP-011",
      {
        conditions: [
          c("1", "environment", "Held in a workshop"),
          c("2", "resources", "multimeter available"),
          c("3", "supervision", "Direct supervision by assessor"),
          c("4", "time", "Minimum 60 minutes"),
        ],
        plannedContext: ctx,
      },
      asr,
    ),
    { unmet: [], allMandatoryMet: true },
  );
  const r = call(
    "POE-MAP-011",
    {
      conditions: [
        c("1", "environment", "Held in a live site", false),
        c("2", "time", "Minimum 120 minutes"),
        c("3", "resources", "oscilloscope"),
      ],
      plannedContext: ctx,
    },
    asr,
  );
  assert.deepEqual([r.unmet.map((u: any) => u.id), r.allMandatoryMet], [["1", "2", "3"], false]);
});
