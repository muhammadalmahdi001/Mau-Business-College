import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
const qa = actor("Q1", "qa_officer");
const reg = actor("R1", "registrar");
const cm = actor("CM", "centre_manager");
const co = actor("C1", "programme_coordinator");
const asr = actor("A1", "internal_assessor");
const ver = actor("V1", "internal_verifier");
test("POE-NITA-001: NITA profile is separate, sourced and makes no unapproved claims", () => {
  const p = {
    bodyId: "NITA",
    displayName: "NITA profile",
    sources: [{ ref: "doc-1", edition: "2024" }],
    outcomeVocabularyId: "nita-v1",
    verified: false,
    approvals: {},
    publicClaims: ["Practice assessments only"],
  };
  assert.equal(
    call(
      "POE-NITA-001",
      { profile: p, otherBodies: [{ bodyId: "CDACC", outcomeVocabularyId: "cd-v1" }] },
      qa,
    ).valid,
    true,
  );
  const bad = call(
    "POE-NITA-001",
    {
      profile: {
        ...p,
        outcomeVocabularyId: "cd-v1",
        sources: [{ ref: "", edition: "" }],
        publicClaims: ["NITA approved testing centre"],
      },
      otherBodies: [{ bodyId: "CDACC", outcomeVocabularyId: "cd-v1" }],
    },
    qa,
  );
  assert.equal(bad.problems.length, 3);
  assert.equal(
    call(
      "POE-NITA-001",
      {
        profile: { ...p, bodyId: "CDACC" },
        otherBodies: [{ bodyId: "CDACC", outcomeVocabularyId: "x" }],
      },
      qa,
    ).valid,
    false,
  );
  assert.equal(
    call(
      "POE-NITA-001",
      {
        profile: { ...p, verified: true, approvals: { testingCentreApprovalRef: "R" } },
        otherBodies: [],
      },
      qa,
    ).mayDisplayApprovalClaim,
    true,
  );
});
test("POE-NITA-003: qualification-pack CSV import groups units and rejects bad rows", () => {
  const csv =
    "trade,qp_code,qp_version,unit_code,unit_title,source_reference\nWelding,QP1,2,U1,Safety,SRC-1\nWelding,QP1,2,U2,Cutting,SRC-1\nWelding,QP1,2,U2,Cutting,SRC-1\nWelding,QP1,x,U3,t,SRC-1\nWelding,QP9,1,U1,t,\nFitting,QP1,2,U4,t,SRC-1\n";
  const r = call("POE-NITA-003", { csv }, co);
  assert.equal(r.packs.length, 1);
  assert.equal(r.packs[0].units.length, 3);
  assert.equal(r.errors.length, 4);
  throws(() => call("POE-NITA-003", { csv: "a,b\n1,2" }, co), /missing columns/);
});
const nreg = [
  { trade: "Welding", grades: ["III", "II"], active: true, sourceReference: "S" },
  { trade: "Old", grades: ["I"], active: false, sourceReference: "" },
];
test("POE-NITA-008: trade and grade must exist in the supplied registry", () => {
  assert.equal(
    call("POE-NITA-008", { candidate: { trade: " welding ", grade: "III" }, registry: nreg }, reg)
      .valid,
    true,
  );
  assert.match(
    call("POE-NITA-008", { candidate: { trade: "Plumbing", grade: "I" }, registry: nreg }, reg)
      .reason,
    /not in the supplied registry/,
  );
  assert.match(
    call("POE-NITA-008", { candidate: { trade: "Old", grade: "I" }, registry: nreg }, reg).reason,
    /inactive/,
  );
  assert.match(
    call("POE-NITA-008", { candidate: { trade: "Welding", grade: "I" }, registry: nreg }, reg)
      .reason,
    /grade/,
  );
});
test("POE-NITA-011: booking references are copied, unique, noticed and not duplicated", () => {
  const rules = { referencePattern: "^BK-\\d{5}$", minNoticeDays: 7 };
  const b = {
    reference: "BK-12345",
    candidateRef: "C1",
    trade: "Welding",
    seriesId: "S1",
    testDate: "2026-11-20",
    centreId: "X",
  };
  assert.equal(
    call("POE-NITA-011", { booking: b, existing: [], rules, asOf: "2026-10-24" }, cm).valid,
    true,
  );
  const r = call(
    "POE-NITA-011",
    {
      booking: b,
      existing: [
        {
          reference: "BK-99999",
          candidateRef: "C1",
          trade: "Welding",
          seriesId: "S1",
          status: "booked",
        },
      ],
      rules,
      asOf: "2026-10-24",
    },
    cm,
  );
  assert.deepEqual([r.valid, r.duplicateOf], [false, "BK-99999"]);
  assert.equal(
    call(
      "POE-NITA-011",
      { booking: { ...b, reference: "bad" }, existing: [], rules, asOf: "2026-10-24" },
      cm,
    ).valid,
    false,
  );
  assert.equal(
    call(
      "POE-NITA-011",
      { booking: { ...b, testDate: "2026-10-26" }, existing: [], rules, asOf: "2026-10-24" },
      cm,
    ).valid,
    false,
  );
  assert.equal(
    call(
      "POE-NITA-011",
      {
        booking: b,
        existing: [
          {
            reference: "BK-99999",
            candidateRef: "C1",
            trade: "Welding",
            seriesId: "S1",
            status: "cancelled",
          },
        ],
        rules,
        asOf: "2026-10-24",
      },
      cm,
    ).valid,
    true,
  );
});
test("POE-NITA-012: series sessions: dates, capacity, duplicates, venue clashes", () => {
  const s = (id: string, o: any = {}) => ({
    id,
    date: "2026-11-05",
    trade: "Welding",
    venueId: "V1",
    capacity: 2,
    candidateRefs: ["a"],
    ...o,
  });
  const ok = call(
    "POE-NITA-012",
    {
      series: { id: "S", start: "2026-11-01", end: "2026-11-30" },
      sessions: [s("1"), s("2", { venueId: "V2" })],
    },
    cm,
  );
  assert.deepEqual([ok.valid, ok.utilisation["1"]], [true, 50]);
  const bad = call(
    "POE-NITA-012",
    {
      series: { id: "S", start: "2026-11-01", end: "2026-11-30" },
      sessions: [s("1", { date: "2026-12-01", candidateRefs: ["a", "a", "b"] }), s("2"), s("3")],
    },
    cm,
  );
  assert.equal(bad.problems.length, 4);
});
test("POE-NITA-013: examiner assignments respect authorisation, independence and daily limits", () => {
  const e = { id: "E1", status: "active", tradeGrades: ["Welding:III"], maxCandidatesPerDay: 2 };
  const c = (ref: string, o: any = {}) => ({
    ref,
    trade: "Welding",
    grade: "III",
    date: "2026-11-05",
    trainerIds: [],
    ...o,
  });
  const r = call(
    "POE-NITA-013",
    {
      examiner: e,
      candidates: [
        c("a"),
        c("b"),
        c("c"),
        c("d", { trade: "Fitting" }),
        c("f", { trainerIds: ["E1"], date: "2026-11-06" }),
        c("g", { learnerId: "E1", date: "2026-11-07" }),
      ],
      alreadyAssignedByDate: {},
    },
    cm,
  );
  assert.deepEqual(r.assigned, ["a", "b"]);
  assert.deepEqual(
    r.refused.map((x: any) => x.reason),
    [
      "daily candidate limit reached",
      "examiner not authorised for this trade/grade",
      "examiner trained this candidate",
      "examiner is the candidate",
    ],
  );
  assert.equal(
    call(
      "POE-NITA-013",
      { examiner: { ...e, status: "suspended" }, candidates: [c("a")], alreadyAssignedByDate: {} },
      cm,
    ).refused.length,
    1,
  );
  assert.equal(
    call(
      "POE-NITA-013",
      { examiner: e, candidates: [c("a")], alreadyAssignedByDate: { "2026-11-05": 2 } },
      cm,
    ).assigned.length,
    0,
  );
});
test("POE-NITA-016: practical task instructions completeness", () => {
  const t = {
    title: "Butt weld on mild steel",
    steps: [
      { n: 1, text: "Prepare the edges" },
      { n: 2, text: "Tack and weld" },
    ],
    timeLimitMin: 120,
    materials: ["plate"],
    tools: ["welder"],
    safetyNotes: ["PPE"],
    marksOrCriteria: ["bead quality"],
  };
  assert.equal(call("POE-NITA-016", { task: t }, asr).valid, true);
  assert.ok(
    call(
      "POE-NITA-016",
      {
        task: {
          ...t,
          steps: [{ n: 2, text: "x" }],
          timeLimitMin: 5,
          materials: [],
          safetyNotes: [],
          marksOrCriteria: [],
        },
      },
      asr,
    ).problems.length >= 6,
  );
});
test("POE-NITA-018: drawing revisions: stale, unapproved and unknown references", () => {
  const d = [
    { number: "D1", revision: "A", approved: true, issuedOn: "2025-01-01" },
    { number: "D1", revision: "B", approved: true, issuedOn: "2026-01-01" },
    { number: "D1", revision: "C", approved: false, issuedOn: "2026-06-01" },
  ];
  const r = call(
    "POE-NITA-018",
    {
      drawings: d,
      taskReferences: [
        { taskId: "t1", drawingNumber: "D1", revision: "A" },
        { taskId: "t2", drawingNumber: "D1", revision: "B" },
        { taskId: "t3", drawingNumber: "D1", revision: "C" },
        { taskId: "t4", drawingNumber: "D9", revision: "A" },
      ],
    },
    asr,
  );
  assert.deepEqual(
    [r.latest, r.stale.map((s: any) => s.taskId), r.unapproved, r.unknown],
    [{ D1: "B" }, ["t1", "t3"], ["t3"], ["t4"]],
  );
});
test("POE-NITA-020: task checklist completion, order and time", () => {
  const s = (n: number, req: boolean, at?: string) => ({ n, required: req, completedAt: at });
  const ok = call(
    "POE-NITA-020",
    {
      steps: [s(1, true, "2026-10-24T09:10:00Z"), s(2, true, "2026-10-24T09:50:00Z"), s(3, false)],
      startedAt: "2026-10-24T09:00:00Z",
      endedAt: "2026-10-24T10:00:00Z",
      timeLimitMin: 90,
    },
    asr,
  );
  assert.deepEqual(
    [ok.status, ok.minutesTaken, ok.withinTime, ok.completed],
    ["complete", 60, true, 2],
  );
  const bad = call(
    "POE-NITA-020",
    {
      steps: [s(1, true, "2026-10-24T09:50:00Z"), s(2, true, "2026-10-24T09:20:00Z"), s(3, true)],
      startedAt: "2026-10-24T09:00:00Z",
      endedAt: "2026-10-24T11:00:00Z",
      timeLimitMin: 90,
    },
    asr,
  );
  assert.deepEqual(
    [bad.status, bad.requiredMissing, bad.outOfOrder, bad.withinTime],
    ["incomplete", [3], [2], false],
  );
  assert.equal(
    call("POE-NITA-020", { steps: [], startedAt: "2026-10-24T09:00:00Z", timeLimitMin: 5 }, asr)
      .status,
    "in_progress",
  );
});
test("POE-NITA-021: materials consumption and equipment return", () => {
  const r = call(
    "POE-NITA-021",
    {
      items: [
        {
          id: "plate",
          kind: "material",
          issued: 10,
          returned: 4,
          expectedConsumption: 5,
          tolerancePct: 10,
        },
        { id: "rod", kind: "material", issued: 10, returned: 5, expectedConsumption: 5 },
        { id: "welder", kind: "equipment", issued: 1, returned: 0 },
        { id: "x", kind: "equipment", issued: 1, returned: 2 },
      ],
    },
    asr,
  );
  assert.deepEqual(
    r.lines.map((l: any) => l.flag),
    ["excess_use", "ok", "not_returned", "returned_more_than_issued"],
  );
  assert.equal(r.lines[0].variancePct, 20);
  assert.equal(r.allReturnedOrAccounted, false);
});
test("POE-NITA-025: oral/theory record weights and section pass marks", () => {
  const s = (name: string, weight: number, score: number, sp?: number) => ({
    name,
    weight,
    score,
    max: 10,
    sectionPassPct: sp,
  });
  assert.deepEqual(
    [
      call(
        "POE-NITA-025",
        { sections: [s("oral", 40, 8), s("theory", 60, 7)], overallPassPct: 70 },
        asr,
      ).overallPct,
      call(
        "POE-NITA-025",
        { sections: [s("oral", 40, 8), s("theory", 60, 7)], overallPassPct: 70 },
        asr,
      ).passed,
    ],
    [74, true],
  );
  const f = call(
    "POE-NITA-025",
    { sections: [s("oral", 40, 10), s("theory", 60, 4, 50)], overallPassPct: 50 },
    asr,
  );
  assert.deepEqual([f.failedSections, f.passed], [["theory"], false]);
  assert.equal(
    call("POE-NITA-025", { sections: [s("a", 50, 11)], overallPassPct: 10 }, asr).problems.length,
    2,
  );
});
test("POE-NITA-027: examiner results submission completeness", () => {
  const r = (c: string, o: any = {}) => ({
    candidateRef: c,
    outcome: "x",
    observationsRecorded: true,
    safetyChecklistDone: true,
    ...o,
  });
  assert.equal(
    call(
      "POE-NITA-027",
      { expectedCandidates: ["a", "b"], results: [r("a"), r("b")], declaration: true },
      asr,
    ).complete,
    true,
  );
  const bad = call(
    "POE-NITA-027",
    {
      expectedCandidates: ["a", "b"],
      results: [r("a", { outcome: undefined, safetyChecklistDone: false }), r("z")],
      declaration: false,
    },
    asr,
  );
  assert.deepEqual(
    [bad.complete, bad.missingResults, bad.unexpected, bad.incomplete[0].issues],
    [false, ["b"], ["z"], ["outcome missing", "safety checklist missing"]],
  );
});
test("POE-NITA-028: result verification workflow and separation of duties", () => {
  const r0 = { status: "submitted", examinerId: "E1", log: [] };
  throws(
    () => call("POE-NITA-028", { result: r0, to: "verified" }, actor("E1", "internal_verifier")),
    /differ from the examiner/,
  );
  const r1 = call("POE-NITA-028", { result: r0, to: "verified" }, ver);
  assert.equal(r1.verifierId, "V1");
  throws(
    () => call("POE-NITA-028", { result: r1, to: "reconciled" }, actor("V1", "registrar")),
    /differ/,
  );
  const r2 = call("POE-NITA-028", { result: r1, to: "reconciled" }, reg);
  assert.equal(r2.log.length, 2);
  throws(() => call("POE-NITA-028", { result: r2, to: "returned" }, reg), /cannot move/);
  throws(() => call("POE-NITA-028", { result: r0, to: "reconciled" }, reg), /cannot move/);
});
test("POE-NITA-038: export template fields and sensitive data redaction", () => {
  const t = {
    id: "t",
    columns: [
      { header: "Candidate", source: "candidateRef" },
      { header: "Outcome", source: "outcome" },
    ],
  };
  assert.equal(
    call(
      "POE-NITA-038",
      {
        template: t,
        availableFields: ["candidateRef", "outcome", "phone"],
        sensitiveFields: ["phone"],
      },
      qa,
    ).valid,
    true,
  );
  const bad = call(
    "POE-NITA-038",
    {
      template: {
        id: "t",
        columns: [
          { header: "P", source: "phone" },
          { header: "P", source: "zzz" },
        ],
      },
      availableFields: ["phone"],
      sensitiveFields: ["phone"],
    },
    qa,
  );
  assert.deepEqual([bad.valid, bad.problems.length, bad.sensitiveIncluded], [false, 3, ["phone"]]);
  assert.equal(
    call(
      "POE-NITA-038",
      {
        template: { ...t, columns: [{ header: "P", source: "phone" }], redactionProfile: "mask" },
        availableFields: ["phone"],
        sensitiveFields: ["phone"],
      },
      qa,
    ).valid,
    true,
  );
});
test("POE-NITA-039: manual workflow tracking with dependencies and evidence", () => {
  const s = (id: string, done: boolean, o: any = {}) => ({
    id,
    label: id,
    ownerId: "o",
    dueOn: "2026-10-20",
    done,
    ...o,
  });
  const r = call(
    "POE-NITA-039",
    {
      steps: [
        s("a", true),
        s("b", false, { dependsOn: ["a"] }),
        s("c", false, { dependsOn: ["b"], dueOn: "2026-12-01" }),
      ],
      asOf: "2026-10-24",
    },
    cm,
  );
  assert.deepEqual(
    [r.progressPct, r.next, r.overdue, r.blocked, r.doneWithoutEvidence],
    [33.3, ["b"], ["b"], [{ id: "c", waitingFor: ["b"] }], ["a"]],
  );
});
const cdProfile = {
  bodyId: "CDACC",
  displayName: "CDACC profile",
  sources: [{ ref: "r", edition: "e" }],
  outcomeVocabularyId: "v",
  publicClaims: ["Evidence packs exported for manual submission"],
};
test("POE-CDACC-001: CDACC profile never declares an unapproved integration", () => {
  assert.deepEqual(call("POE-CDACC-001", { profile: cdProfile }, qa), {
    valid: true,
    problems: [],
    status: "unverified",
  });
  const bad = call(
    "POE-CDACC-001",
    {
      profile: {
        ...cdProfile,
        integrationDeclared: true,
        publicClaims: ["Fully integrated with CDACC"],
        sources: [],
      },
    },
    qa,
  );
  assert.equal(bad.problems.length, 3);
  assert.equal(
    call("POE-CDACC-001", { profile: { ...cdProfile, verifiedBy: "Q9" } }, qa).status,
    "verified",
  );
});
test("POE-CDACC-002: portfolio-to-qualification mapping uses effective, verified registry entries", () => {
  const reg2 = [
    {
      code: "Q1",
      title: "t",
      version: "1",
      verified: true,
      effectiveFrom: "2024-01-01",
      effectiveTo: "2025-12-31",
    },
    { code: "Q1", title: "t", version: "2", verified: false, effectiveFrom: "2026-01-01" },
  ];
  assert.deepEqual(
    call("POE-CDACC-002", { qualificationCode: "Q1", registry: reg2, openedOn: "2025-06-01" }, co),
    { found: true, entry: { code: "Q1", version: "1" }, warnings: [] },
  );
  assert.equal(
    call("POE-CDACC-002", { qualificationCode: "Q1", registry: reg2, openedOn: "2026-06-01" }, co)
      .warnings.length,
    1,
  );
  assert.equal(
    call("POE-CDACC-002", { qualificationCode: "Q9", registry: reg2, openedOn: "2026-06-01" }, co)
      .found,
    false,
  );
});
test("POE-CDACC-004: curriculum/unit import", () => {
  const csv =
    "unit_code,unit_title,qualification_code,version,source_reference\nU1,Safety,Q1,1,S\nU1,Safety,Q1,1,S\nU2,Tools,Q9,1,S\nU3,,Q1,1,S\n";
  const r = call("POE-CDACC-004", { csv, knownQualificationCodes: ["Q1"] }, co);
  assert.deepEqual([r.units.length, r.errors.map((e: any) => e.line)], [1, [3, 4, 5]]);
  throws(() => call("POE-CDACC-004", { csv: "x\n1" }, co), /missing columns/);
});
test("POE-CDACC-005: imported standards: source, duplicate content, version regression", () => {
  const i = (id: string, v: string, sha: string, at: string, src = "official") => ({
    importId: id,
    standardCode: "S",
    version: v,
    sha256: sha,
    source: src,
    importedAt: at,
    importedBy: "u",
  });
  const r = call(
    "POE-CDACC-005",
    {
      imports: [
        i("1", "2", "a", "2026-01-01"),
        i("2", "10", "b", "2026-02-01"),
        i("3", "3", "c", "2026-03-01"),
        i("4", "10", "b", "2026-04-01"),
        i("5", "11", "d", "2026-05-01", " "),
      ],
    },
    qa,
  );
  assert.deepEqual(r.latest, { S: { importId: "5", version: "11" } });
  assert.deepEqual(
    r.problems.map((p: any) => p.importId),
    ["3", "4", "5"],
  );
});
test("POE-CDACC-006: continuous compilation pace vs plan", () => {
  const plan = { start: "2026-01-01", end: "2026-12-31", criteriaTotal: 10 };
  const ev = (n: number) => ({
    collectedAt: "2026-03-01",
    criterionIds: Array.from({ length: n }, (_, k) => "c" + k),
    status: "submitted",
  });
  const behind = call("POE-CDACC-006", { plan, evidence: [ev(1)], asOf: "2026-07-01" });
  assert.equal(behind.status, "behind");
  assert.equal(
    call("POE-CDACC-006", { plan, evidence: [ev(5)], asOf: "2026-07-01" }).status,
    "on_track",
  );
  assert.equal(
    call("POE-CDACC-006", { plan, evidence: [ev(9)], asOf: "2026-03-01" }).status,
    "ahead",
  );
  assert.equal(
    call("POE-CDACC-006", { plan, evidence: [{ ...ev(5), status: "draft" }], asOf: "2026-07-01" })
      .criteriaCovered,
    0,
  );
});
test("POE-CDACC-008: readiness before summative assessment", () => {
  const b = {
    coveragePct: 100,
    coverageThresholdPct: 100,
    unitsDecidedByTrainer: 3,
    unitsTotal: 3,
    declarationsSigned: true,
    documentation: { required: 4, verified: 4 },
    openReturns: 0,
    physicalEvidenceHeld: true,
    indexGenerated: true,
  };
  assert.deepEqual(call("POE-CDACC-008", b), { ready: true, blockers: [], advisories: [] });
  const r = call("POE-CDACC-008", {
    ...b,
    coveragePct: 80,
    declarationsSigned: false,
    documentation: { required: 4, verified: 1 },
    openReturns: 2,
    indexGenerated: false,
    unitsDecidedByTrainer: 1,
    physicalEvidenceHeld: false,
  });
  assert.equal(r.blockers.length, 5);
  assert.equal(r.advisories.length, 2);
});
test("POE-CDACC-009: practical assessment workflow enforces identity, safety and assessor", () => {
  const a0 = { status: "scheduled", assessorId: "A1", learnerId: "L1", log: [] };
  throws(
    () => call("POE-CDACC-009", { assessment: a0, to: "candidate_checked_in" }, asr),
    /identity/,
  );
  const a1 = call(
    "POE-CDACC-009",
    { assessment: a0, to: "candidate_checked_in", identityConfirmed: true },
    asr,
  );
  throws(() => call("POE-CDACC-009", { assessment: a1, to: "in_progress" }, asr), /safety/);
  const a2 = call("POE-CDACC-009", { assessment: a1, to: "in_progress", safetyBriefed: true }, asr);
  throws(
    () =>
      call("POE-CDACC-009", { assessment: a2, to: "completed" }, actor("A2", "internal_assessor")),
    /assigned assessor/,
  );
  const a3 = call("POE-CDACC-009", { assessment: a2, to: "completed" }, asr);
  assert.equal(call("POE-CDACC-009", { assessment: a3, to: "recorded" }, asr).log.length, 4);
  throws(() => call("POE-CDACC-009", { assessment: a0, to: "completed" }, asr), /cannot move/);
});
test("POE-CDACC-013: internal assessor report arithmetic and declaration", () => {
  const u = (code: string, l: number, c: number, n: number, d: number) => ({
    unitCode: code,
    learners: l,
    competent: c,
    notYet: n,
    deferred: d,
  });
  const ok = call(
    "POE-CDACC-013",
    {
      unitDecisions: [u("U1", 10, 8, 2, 0), u("U2", 10, 10, 0, 0)],
      observationsRecorded: 20,
      questioningRecords: 20,
      issuesNoted: [],
      assessorId: "A1",
      declarationSigned: true,
    },
    asr,
  );
  assert.deepEqual([ok.valid, ok.report.totalLearners, ok.report.competentPct], [true, 20, 90]);
  const bad = call(
    "POE-CDACC-013",
    {
      unitDecisions: [u("U1", 10, 8, 1, 0)],
      observationsRecorded: 0,
      questioningRecords: 0,
      issuesNoted: [],
      assessorId: "A1",
      declarationSigned: false,
    },
    asr,
  );
  assert.equal(bad.problems.length, 2);
  throws(() => call("POE-CDACC-013", { unitDecisions: [] }, co), /role/);
});
test("POE-CDACC-015: external assessment preparation timeline", () => {
  const i = (id: string, d: number, done: boolean, m = true) => ({
    id,
    label: id,
    dueBeforeDays: d,
    done,
    owner: "o",
    mandatory: m,
  });
  const r = call(
    "POE-CDACC-015",
    {
      assessmentDate: "2026-11-10",
      asOf: "2026-11-01",
      items: [i("a", 30, false), i("b", 5, false), i("c", 20, true), i("d", 2, false, false)],
    },
    co,
  );
  assert.deepEqual(
    [r.daysToAssessment, r.items.map((x: any) => x.status), r.ready],
    [9, ["overdue", "due_soon", "done", "due_soon"], false],
  );
  assert.equal(
    call(
      "POE-CDACC-015",
      {
        assessmentDate: "2026-11-10",
        asOf: "2026-11-01",
        items: [i("c", 20, true), i("d", 2, false, false)],
      },
      co,
    ).ready,
    true,
  );
});
test("POE-CDACC-018: assessment summary labels drafts and carries disclaimers", () => {
  const u = {
    unitCode: "U1",
    evidenceItems: 4,
    criteriaCovered: 3,
    criteriaTotal: 4,
    recommendation: "incomplete",
  };
  const d = call("POE-CDACC-018", { units: [u], generatedFromFinalDecisions: false });
  assert.match(d.statusLine, /DRAFT/);
  assert.equal(d.rows[0].coveragePct, 75);
  assert.equal(d.disclaimers.length, 2);
  const f = call("POE-CDACC-018", {
    candidateRef: "X",
    units: [u],
    generatedFromFinalDecisions: true,
  });
  assert.match(f.statusLine, /final internal decisions/);
  assert.equal(f.disclaimers.length, 1);
});
test("POE-CDACC-019: series and candidate references follow configured patterns", () => {
  const config = {
    seriesPattern: "^\\d{4}-[A-Z]\\d$",
    candidatePattern: "^[A-Z]{3}\\d{6}$",
    verified: false,
  };
  assert.equal(
    call("POE-CDACC-019", { series: "2026-A1", candidateRef: "ABC123456", config }, reg).valid,
    true,
  );
  const r = call(
    "POE-CDACC-019",
    { series: "x", candidateRef: "y", config, knownSeries: ["2026-A1"] },
    reg,
  );
  assert.deepEqual([r.valid, r.problems.length, r.configVerified], [false, 3, false]);
});
test("POE-CDACC-023: gap-review corrective actions cover gaps with owners", () => {
  const gaps = [
    { criterionId: "a", code: "1.1", kind: "missing" },
    { criterionId: "b", code: "1.2", kind: "insufficient" },
  ];
  const r = call(
    "POE-CDACC-023",
    {
      gaps,
      actions: [
        {
          criterionId: "a",
          action: "Collect a supervisor observation record",
          ownerId: "T1",
          dueOn: "2026-11-01",
        },
        { criterionId: "x", action: "short", ownerId: "", dueOn: "2027-01-01" },
      ],
      assessmentDate: "2026-12-01",
    },
    asr,
  );
  assert.deepEqual(
    [r.covered, r.uncovered, r.lateActions, r.problems.length],
    [["1.1"], ["1.2"], ["x"], 2],
  );
});
test("POE-CDACC-028: manual submission tracking never implies submission before confirmation", () => {
  const s = (id: string, done: boolean) => ({ id, label: id, ownerId: "o", done });
  const r = call(
    "POE-CDACC-028",
    { steps: [s("a", true), s("b", false)], submissionConfirmed: false },
    reg,
  );
  assert.deepEqual(
    [r.progressPct, r.remaining, r.canRecordReference, r.wording],
    [50, ["b"], false, "Prepared for manual submission - not yet submitted"],
  );
  throws(
    () =>
      call(
        "POE-CDACC-028",
        { steps: [s("a", true)], submissionConfirmed: false, reference: "R1" },
        reg,
      ),
    /after confirmed submission/,
  );
  const ok = call(
    "POE-CDACC-028",
    { steps: [s("a", true)], submissionConfirmed: true, reference: "R1" },
    reg,
  );
  assert.deepEqual(
    [ok.canRecordReference, ok.wording],
    [true, "Submitted manually and confirmed by the recipient"],
  );
});
