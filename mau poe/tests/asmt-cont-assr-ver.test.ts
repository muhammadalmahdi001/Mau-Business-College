import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, ev, cr, throws } from "./helpers";
const stu = actor("L1", "student");
const asr = actor("A1", "internal_assessor");
const ver = actor("V1", "internal_verifier");
test("POE-ASMT-019: new version only when content hash changes", () => {
  const t = { id: "T", version: 2, status: "approved", contentSha256: "a" };
  assert.equal(call("POE-ASMT-019", { tool: t, newContentSha256: "b" }, asr).next.version, 3);
  assert.equal(call("POE-ASMT-019", { tool: t, newContentSha256: "a" }, asr).changed, false);
  throws(
    () => call("POE-ASMT-019", { tool: { ...t, status: "retired" }, newContentSha256: "b" }, asr),
    /retired/,
  );
});
test("POE-ASMT-020: approval enforces author/validator/approver separation", () => {
  const t = { id: "T", version: 1, status: "draft", authorId: "A1" };
  throws(
    () => call("POE-ASMT-020", { tool: t, to: "in_validation" }, asr),
    /differ from the author/,
  );
  const v = call("POE-ASMT-020", { tool: t, to: "in_validation" }, ver);
  assert.equal(v.validatedBy, "V1");
  throws(() => call("POE-ASMT-020", { tool: v, to: "approved" }, ver), /differ/);
  assert.equal(
    call("POE-ASMT-020", { tool: v, to: "approved" }, actor("Q1", "qa_officer")).approvedBy,
    "Q1",
  );
  throws(
    () => call("POE-ASMT-020", { tool: t, to: "approved" }, actor("Q1", "qa_officer")),
    /cannot move/,
  );
});
test("POE-ASMT-025: weights all-or-none, positive and totalling expected sum", () => {
  assert.equal(
    call(
      "POE-ASMT-025",
      {
        criteria: [
          { id: "a", weight: 60 },
          { id: "b", weight: 40 },
        ],
      },
      asr,
    ).ok,
    true,
  );
  assert.equal(
    call("POE-ASMT-025", { criteria: [{ id: "a", weight: 60 }, { id: "b" }] }, asr).ok,
    false,
  );
  assert.equal(
    call(
      "POE-ASMT-025",
      {
        criteria: [
          { id: "a", weight: 60 },
          { id: "b", weight: 30 },
        ],
      },
      asr,
    ).problems.length,
    1,
  );
  assert.equal(call("POE-ASMT-025", { criteria: [{ id: "a" }] }, asr).ok, true);
});
test("POE-ASMT-023: evidence matrix shows unassessed and single-method criteria", () => {
  const r = call(
    "POE-ASMT-023",
    {
      tasks: [
        { id: "t1", method: "observation", criterionIds: ["c1", "c2"] },
        { id: "t2", method: "oral", criterionIds: ["c1"] },
      ],
      criteria: [
        { id: "c1", code: "1.1" },
        { id: "c2", code: "1.2" },
        { id: "c3", code: "1.3" },
      ],
    },
    asr,
  );
  assert.deepEqual(r.unassessed, ["1.3"]);
  assert.deepEqual(r.singleMethod, ["1.2"]);
});
test("POE-ASMT-035: formative records cannot become summative decisions", () => {
  assert.equal(
    call("POE-ASMT-035", { record: { type: "formative" }, asDecision: true }).allowed,
    false,
  );
  assert.equal(
    call("POE-ASMT-035", { record: { type: "summative", outcome: "x" }, asDecision: true }).allowed,
    true,
  );
});
test("POE-ASMT-037: only approved tool versions in controlled workflows", () => {
  assert.equal(
    call("POE-ASMT-037", {
      tool: { id: "T", version: 3, status: "approved" },
      workflow: "controlled",
    }).toolRef,
    "T@v3",
  );
  throws(
    () =>
      call("POE-ASMT-037", {
        tool: { id: "T", version: 4, status: "draft" },
        workflow: "controlled",
      }),
    /only approved/,
  );
  assert.equal(
    call("POE-ASMT-037", { tool: { id: "T", version: 4, status: "draft" }, workflow: "formative" })
      .permitted,
    true,
  );
});
test("POE-ASMT-033: adjustments need approval and must not alter the standard", () => {
  const a = {
    type: "extra_time",
    description: "Extra 25% time for practical",
    approvedBy: "C1",
    validFrom: "2026-09-01",
  };
  assert.equal(
    call("POE-ASMT-033", { adjustment: a, assessmentDate: "2026-10-01" }, asr).applies,
    true,
  );
  assert.equal(
    call(
      "POE-ASMT-033",
      { adjustment: { ...a, approvedBy: undefined }, assessmentDate: "2026-10-01" },
      asr,
    ).applies,
    false,
  );
  assert.equal(
    call(
      "POE-ASMT-033",
      { adjustment: { ...a, alteresStandard: true }, assessmentDate: "2026-10-01" },
      asr,
    ).problems.length,
    1,
  );
  assert.equal(
    call("POE-ASMT-033", { adjustment: a, assessmentDate: "2026-08-01" }, asr).applies,
    false,
  );
});

test("POE-CONT-006: reassessment attempts and cooling-off", () => {
  const at = [{ at: "2026-10-20T00:00:00Z", outcome: "nyc" }];
  assert.equal(
    call("POE-CONT-006", { attempts: at, maxAttempts: 3, coolingOffDays: 7 }, asr).eligible,
    false,
  );
  assert.equal(
    call("POE-CONT-006", { attempts: at, maxAttempts: 3, coolingOffDays: 1 }, asr).eligible,
    true,
  );
  assert.equal(
    call("POE-CONT-006", { attempts: [...at, ...at, ...at], maxAttempts: 3 }, asr).eligible,
    false,
  );
});
test("POE-CONT-010: unit progress statuses", () => {
  const base = {
    id: "u",
    code: "U",
    criteriaTotal: 4,
    criteriaCovered: 0,
    practicalTasksTotal: 2,
    practicalTasksDone: 0,
    knowledgeItemsTotal: 1,
    knowledgeItemsDone: 0,
  };
  const r = call("POE-CONT-010", {
    units: [
      base,
      { ...base, criteriaCovered: 2 },
      { ...base, criteriaCovered: 4, practicalTasksDone: 2, knowledgeItemsDone: 1 },
    ],
  });
  assert.deepEqual(
    r.map((x: any) => x.status),
    ["not_started", "in_progress", "ready_for_review"],
  );
});
test("POE-CONT-017: activity completion never equals competence", () => {
  const r = call("POE-CONT-017", {
    activities: [
      { id: "a", completed: true, criterionIds: ["c1", "c2"], requiresAssessorJudgement: true },
    ],
    decisions: [
      { criterionId: "c1", outcome: "competent", status: "final" },
      { criterionId: "c2", outcome: "competent", status: "recommended" },
    ],
  });
  assert.equal(r.find((x: any) => x.criterionId === "c1").competent, true);
  assert.equal(r.find((x: any) => x.criterionId === "c2").competent, false);
});
test("POE-CONT-019: configurable readiness checks", () => {
  const facts = {
    coveragePct: 90,
    openReturns: 0,
    declarationsSigned: true,
    practicalOutstanding: 1,
    workplaceHours: 100,
  };
  const r = call("POE-CONT-019", {
    checks: [
      { id: "1", label: "cov", kind: "min_coverage_pct", threshold: 100 },
      { id: "2", label: "ret", kind: "no_open_returns" },
      { id: "3", label: "hrs", kind: "min_workplace_hours", threshold: 80 },
    ],
    facts,
  });
  assert.equal(r.ready, false);
  assert.deepEqual(
    r.results.map((x: any) => x.pass),
    [false, true, true],
  );
});

test("POE-REF-010: reflections versioned, identical text not duplicated, locked ones protected", () => {
  const a = call(
    "POE-REF-010",
    { history: [], evidenceId: "E", text: "x".repeat(40), id: "R1" },
    stu,
  );
  assert.equal(a.history[0].version, 1);
  assert.equal(
    call(
      "POE-REF-010",
      { history: a.history, evidenceId: "E", text: "x".repeat(40), id: "R2" },
      stu,
    ).created,
    false,
  );
  const b = call(
    "POE-REF-010",
    { history: a.history, evidenceId: "E", text: "y".repeat(40), id: "R2" },
    stu,
  );
  assert.equal(b.history[1].version, 2);
  throws(
    () =>
      call(
        "POE-REF-010",
        {
          history: [{ ...a.history[0], locked: true }],
          evidenceId: "E",
          text: "z".repeat(40),
          id: "R3",
        },
        stu,
      ),
    /locked/,
  );
  throws(() => call("POE-REF-010", { history: [], evidenceId: "E", text: "short", id: "R" }, stu));
});
test("POE-REF-012: AI disclosure rules and practical-record guard", () => {
  assert.equal(
    call("POE-REF-012", {
      aiPolicy: "prohibited",
      disclosure: { used: true, tool: "X", purpose: "y" },
      kind: "reflection",
    }).valid,
    false,
  );
  const ok = call("POE-REF-012", {
    aiPolicy: "permitted_with_disclosure",
    disclosure: { used: true, tool: "Claude", purpose: "grammar", percentAssisted: "minor" },
    kind: "practical_record",
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.mayEvidencePractical, false);
  assert.equal(
    call("POE-REF-012", {
      aiPolicy: "permitted_with_disclosure",
      disclosure: { used: false },
      kind: "reflection",
    }).label,
    "learner-authored",
  );
  throws(() => call("POE-REF-012", { aiPolicy: "prohibited", kind: "reflection" }));
});

const q = {
  assessorId: "A1",
  qualificationIds: ["Q1"],
  unitCodes: ["U1"],
  validFrom: "2026-01-01",
  accreditationRef: "ACC1",
  status: "active",
};
test("POE-ASSR-002: assessor authorisation checks", () => {
  assert.equal(
    call("POE-ASSR-002", { assessor: q, qualificationId: "Q1", unitCode: "U1" }).authorised,
    true,
  );
  assert.equal(
    call("POE-ASSR-002", { assessor: { ...q, status: "suspended" }, qualificationId: "Q1" })
      .authorised,
    false,
  );
  assert.equal(call("POE-ASSR-002", { assessor: q, qualificationId: "Q2" }).reasons.length, 1);
  assert.equal(
    call("POE-ASSR-002", { assessor: { ...q, validTo: "2026-06-01" }, qualificationId: "Q1" })
      .authorised,
    false,
  );
});
test("POE-ASSR-004: balances load, respects capacity, conflicts and leave", () => {
  const r = call(
    "POE-ASSR-004",
    {
      portfolios: [
        { id: "p1", learnerId: "L1" },
        { id: "p2", learnerId: "L2" },
        { id: "p3", learnerId: "L3" },
      ],
      assessors: [
        { id: "a", openCount: 0, capacity: 5, qualified: true, conflicts: ["L1"] },
        { id: "b", openCount: 4, capacity: 5, qualified: true },
        { id: "c", openCount: 0, capacity: 5, qualified: true, onLeave: true },
      ],
    },
    actor("C1", "programme_coordinator"),
  );
  assert.deepEqual(
    r.assignments.map((x: any) => [x.portfolioId, x.assessorId]),
    [
      ["p1", "b"],
      ["p2", "a"],
      ["p3", "a"],
    ],
  );
  assert.equal(
    call(
      "POE-ASSR-004",
      { portfolios: [{ id: "p", learnerId: "L" }], assessors: [] },
      actor("C1", "programme_coordinator"),
    ).unassigned.length,
    1,
  );
});
test("POE-ASSR-018: declarations are personal and conflicts trigger reassignment", () => {
  const d = {
    type: "conflict_of_interest",
    statement: "I taught this learner privately before.",
    learnerId: "L1",
    hasConflict: true,
    conflictDetails: "Private tutoring in 2025",
  };
  const r = call("POE-ASSR-018", { declaration: d, assessorId: "A1" }, asr);
  assert.equal(r.record.reassignRequired, true);
  throws(() => call("POE-ASSR-018", { declaration: d, assessorId: "A2" }, asr), /personally/);
  throws(
    () =>
      call("POE-ASSR-018", { declaration: { ...d, conflictDetails: "" }, assessorId: "A1" }, asr),
    /conflict details/,
  );
});
test("POE-ASSR-022: outcomes must be in the body vocabulary", () => {
  const vocab = {
    bodyId: "B",
    version: "1",
    verified: false,
    outcomes: [
      { value: "c", label: "Competent", competent: true },
      { value: "nyc", label: "Not yet competent", competent: false },
    ],
  };
  assert.equal(call("POE-ASSR-022", { vocab, outcome: "c", bodyId: "B" }).competent, true);
  throws(() => call("POE-ASSR-022", { vocab, outcome: "pass", bodyId: "B" }), /not in/);
  throws(() => call("POE-ASSR-022", { vocab, outcome: "c", bodyId: "X" }), /different/);
  assert.equal(call("POE-ASSR-022", { vocab, outcome: "c", bodyId: "B" }).vocabVerified, false);
});
test("POE-ASSR-023: handover requires different assessor and carries recommendations", () => {
  const r = call(
    "POE-ASSR-023",
    {
      fromAssessorId: "A1",
      toAssessorId: "A2",
      portfolioIds: ["p"],
      openDecisions: [{ portfolioId: "p", status: "recommended" }],
      reason: "assessor on extended leave",
    },
    actor("C1", "programme_coordinator"),
  );
  assert.equal(r.handover.carriedOpenDecisions, 1);
  throws(() =>
    call(
      "POE-ASSR-023",
      {
        fromAssessorId: "A1",
        toAssessorId: "A1",
        portfolioIds: [],
        openDecisions: [],
        reason: "assessor on extended leave",
      },
      actor("C1", "programme_coordinator"),
    ),
  );
});
test("POE-ASSR-024: no self-approval and no verifying own decision", () => {
  throws(() => call("POE-ASSR-024", { action: "approve", learnerId: "L1" }, stu), /own/);
  throws(
    () => call("POE-ASSR-024", { action: "verify", learnerId: "L1", assessorId: "V1" }, ver),
    /someone other/,
  );
  assert.equal(
    call("POE-ASSR-024", { action: "verify", learnerId: "L1", assessorId: "A1" }, ver).permitted,
    true,
  );
});
test("POE-ASSR-030: recommendations promoted only by a different authorised person", () => {
  const d = {
    id: "D",
    portfolioId: "P",
    outcome: "competent",
    decidedBy: "A1",
    decidedAt: "x",
    evidenceIds: [],
    status: "recommended",
  };
  assert.equal(
    call("POE-ASSR-030", { decision: d, promote: false, requireIndependentApproval: true }, asr)
      .status,
    "recommended",
  );
  throws(
    () =>
      call("POE-ASSR-030", { decision: d, promote: true, requireIndependentApproval: true }, asr),
    /different person|not authorised/,
  );
  assert.equal(
    call("POE-ASSR-030", { decision: d, promote: true, requireIndependentApproval: true }, ver)
      .status,
    "final",
  );
  throws(
    () =>
      call(
        "POE-ASSR-030",
        { decision: { ...d, status: "final" }, promote: true, requireIndependentApproval: false },
        ver,
      ),
    /only recommendations/,
  );
});

test("POE-VER-004: sampling is reproducible, covers every assessor and boosts new assessors", () => {
  const pop = Array.from({ length: 20 }, (_, i) => ({
    id: `p${i}`,
    assessorId: i < 10 ? "a1" : "a2",
    unitId: `u${i % 4}`,
    programmeId: "P",
    newAssessor: i >= 10,
  }));
  const a = call(
    "POE-VER-004",
    { population: pop, baseRatePct: 20, minPerAssessor: 2, seed: "S1" },
    ver,
  );
  const b = call(
    "POE-VER-004",
    { population: pop, baseRatePct: 20, minPerAssessor: 2, seed: "S1" },
    ver,
  );
  assert.deepEqual(a.sample, b.sample);
  assert.equal(a.perAssessor.a1, 2);
  assert.equal(a.perAssessor.a2, 5);
  assert.notDeepEqual(
    a.sample,
    call("POE-VER-004", { population: pop, baseRatePct: 20, minPerAssessor: 2, seed: "S2" }, ver)
      .sample,
  );
  throws(() =>
    call("POE-VER-004", { population: pop, baseRatePct: 0, minPerAssessor: 1, seed: "s" }, ver),
  );
});
test("POE-VER-018: disagreements documented and escalated after repeats", () => {
  assert.equal(
    call(
      "POE-VER-018",
      { assessorOutcome: "c", verifierOutcome: "c", notes: "", priorDisagreements: 0 },
      ver,
    ).disagreement,
    false,
  );
  const r = call(
    "POE-VER-018",
    {
      assessorOutcome: "c",
      verifierOutcome: "nyc",
      notes: "Evidence for 2.1 is not authentic per interview.",
      priorDisagreements: 1,
    },
    ver,
  );
  assert.equal(r.escalate, true);
  throws(() =>
    call(
      "POE-VER-018",
      { assessorOutcome: "c", verifierOutcome: "nyc", notes: "x", priorDisagreements: 0 },
      ver,
    ),
  );
});
test("POE-VER-024: revisions append a corrected record; original preserved; independent review", () => {
  const h = [
    {
      id: "D1",
      portfolioId: "P",
      outcome: "nyc",
      decidedBy: "A1",
      decidedAt: "t",
      evidenceIds: [],
      status: "final",
    },
  ];
  const r = call(
    "POE-VER-024",
    {
      history: h,
      targetId: "D1",
      revised: {
        outcome: "competent",
        rationale: "Additional oral evidence confirmed competence.",
        evidenceIds: ["E1"],
      },
      newId: "D2",
      reviewerId: "V9",
    },
    ver,
  );
  assert.equal(r.length, 2);
  assert.equal(r[0].outcome, "nyc");
  assert.equal(r[1].status, "corrected");
  throws(
    () =>
      call(
        "POE-VER-024",
        {
          history: h,
          targetId: "D1",
          revised: { outcome: "c", rationale: "x".repeat(25), evidenceIds: [] },
          newId: "D3",
          reviewerId: "A1",
        },
        ver,
      ),
    /independent/,
  );
  throws(() =>
    call(
      "POE-VER-024",
      {
        history: h,
        targetId: "NOPE",
        revised: { outcome: "c", rationale: "x".repeat(25), evidenceIds: [] },
        newId: "D3",
      },
      ver,
    ),
  );
});
test("POE-VER-026: recurring issues within the window above the threshold", () => {
  const f = (at: string) => ({
    assessorId: "A1",
    programmeId: "P",
    category: "insufficient_feedback",
    at,
  });
  const r = call(
    "POE-VER-026",
    {
      findings: [f("2026-10-01"), f("2026-09-20"), f("2026-09-01"), f("2025-01-01")],
      threshold: 3,
      windowDays: 90,
      asOf: "2026-10-22T00:00:00Z",
    },
    actor("Q1", "qa_officer"),
  );
  assert.equal(r.length, 1);
  assert.equal(r[0].count, 3);
  assert.equal(
    call(
      "POE-VER-026",
      { findings: [f("2026-10-01")], threshold: 3, windowDays: 90, asOf: "2026-10-22T00:00:00Z" },
      actor("Q1", "qa_officer"),
    ).length,
    0,
  );
});
