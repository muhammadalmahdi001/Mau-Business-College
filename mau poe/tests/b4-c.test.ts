import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
const asr = actor("A1", "internal_assessor");
const trn = actor("T1", "trainer");
const co = actor("C1", "programme_coordinator");
const stu = actor("L1", "student");

test("POE-ASMT-006: resources are checked per cohort with declared substitutes only; unsafe safety-critical kit blocks", () => {
  const required = [
    { key: "drill", label: "Drill", substitutes: ["drill2"] },
    { key: "ppe", label: "PPE set", safetyCritical: true },
  ];
  const provided = [
    { key: "drill", quantity: 3 },
    { key: "drill2", quantity: 5 },
    { key: "ppe", quantity: 4, condition: "unsafe" },
  ];
  const r = call("POE-ASMT-006", { required, provided, learners: 5 }, asr);
  assert.deepEqual(
    [r.ready, r.substitutions, r.shortages, r.unsafe],
    [
      false,
      [{ key: "drill", usedInstead: "drill2" }],
      [{ key: "ppe", needed: 5, have: 0 }],
      ["ppe"],
    ],
  );
  assert.deepEqual(r.blockers, [
    "PPE set: safety-critical resource short by 5",
    "PPE set: only unsafe units on site",
  ]);
  assert.deepEqual(
    call(
      "POE-ASMT-006",
      {
        required,
        provided: [
          { key: "drill", quantity: 5 },
          { key: "ppe", quantity: 5 },
        ],
        learners: 5,
      },
      asr,
    ),
    { ready: true, shortages: [], substitutions: [], unsafe: [], blockers: [] },
  );
  assert.equal(
    call(
      "POE-ASMT-006",
      {
        required: [{ key: "x", label: "X", quantityPerLearner: 2 }],
        provided: [{ key: "x", quantity: 7, condition: "needs_repair" }],
        learners: 4,
      },
      asr,
    ).shortages[0].have,
    0,
  );
});

test("POE-ASMT-009: observation plans need enough qualified, independent, spaced observations covering every criterion", () => {
  const o = (id: string, date: string, crit: string[], observerId = "A1") => ({
    id,
    date,
    observerId,
    criterionIds: crit,
    setting: "workshop",
  });
  const base = {
    learnerId: "L1",
    criterionIds: ["c1", "c2", "c3"],
    minObservations: 3,
    minGapDays: 3,
    qualifiedObserverIds: ["A1"],
  };
  const r = call(
    "POE-ASMT-009",
    { ...base, observations: [o("o1", "2026-09-01", ["c1", "c2"]), o("o2", "2026-09-02", ["c2"])] },
    asr,
  );
  assert.deepEqual(
    [r.valid, r.uncovered, r.criteriaObservedOnlyOnce, r.tooClose, r.problems.length],
    [false, ["c3"], ["c1"], [{ a: "o1", b: "o2" }], 3],
  );
  const good = call(
    "POE-ASMT-009",
    {
      ...base,
      observations: [
        o("o1", "2026-09-01", ["c1", "c2"]),
        o("o2", "2026-09-08", ["c2", "c3"]),
        o("o3", "2026-09-15", ["c1", "c3"]),
      ],
    },
    asr,
  );
  assert.deepEqual([good.valid, good.criteriaObservedOnlyOnce], [true, []]);
  const self = call(
    "POE-ASMT-009",
    {
      ...base,
      minGapDays: 0,
      observations: [
        o("o1", "2026-09-01", ["c1", "c2", "c3", "zz"], "L1"),
        o("o2", "2026-09-08", ["c1"], "X9"),
        o("o3", "2026-09-15", ["c2"]),
      ],
    },
    asr,
  );
  assert.ok(
    self.problems.some((p: string) => /cannot observe their own/.test(p)) &&
      self.problems.some((p: string) => /not on the qualified list/.test(p)) &&
      self.problems.some((p: string) => /criterion zz is not part/.test(p)),
  );
});

test("POE-ASMT-010: oral sessions are scored on model-answer points; stray points, extra probes and unnamed interpreters are flagged", () => {
  const q = (
    questionId: string,
    criterionId: string,
    hit: string[],
    model: string[],
    o: any = {},
  ) => ({
    questionId,
    criterionId,
    asked: true,
    probesUsed: 0,
    pointsHit: hit,
    modelPoints: model,
    ...o,
  });
  const base = {
    sessionId: "S1",
    assessorId: "A1",
    learnerId: "L1",
    maxProbesPerQuestion: 2,
    minPointsPct: 60,
  };
  const r = call(
    "POE-ASMT-010",
    {
      ...base,
      questions: [
        q("q1", "c1", ["p1", "p2"], ["p1", "p2", "p3"], { probesUsed: 1 }),
        q("q2", "c1", ["p1"], ["p1", "p2"]),
        q("q3", "c2", ["a", "b"], ["a", "b"]),
      ],
    },
    asr,
  );
  assert.deepEqual(
    r.perQuestion.map((p: any) => [p.pointsPct, p.satisfied]),
    [
      [66.7, true],
      [50, false],
      [100, true],
    ],
  );
  assert.deepEqual(
    [r.criteriaSatisfied, r.criteriaNotSatisfied, r.recommendation],
    [["c2"], ["c1"], "further_questioning_needed"],
  );
  assert.equal(
    call(
      "POE-ASMT-010",
      { ...base, questions: [q("q1", "c1", ["p1", "p2"], ["p1", "p2", "p3"])] },
      asr,
    ).recommendation,
    "consistent_with_competent",
  );
  const flags = call(
    "POE-ASMT-010",
    {
      ...base,
      interpreterUsed: true,
      questions: [
        q("q1", "c1", ["zz"], ["p1"], { probesUsed: 5 }),
        { ...q("q2", "c2", [], ["a"]), asked: false },
      ],
    },
    asr,
  );
  assert.equal(flags.problems.length, 4);
  throws(
    () => call("POE-ASMT-010", { ...base, questions: [] }, actor("A2", "internal_assessor")),
    /recorded by the assessor/,
  );
  throws(
    () => call("POE-ASMT-010", { ...base, learnerId: "A1", questions: [] }, asr),
    /cannot be the same person/,
  );
});

test("POE-ASMT-012: practical demonstration outcome hinges on critical steps; sequence and time are reported separately", () => {
  const st = (id: string, order: number, o: any = {}) => ({
    id,
    label: id,
    order,
    critical: false,
    performed: true,
    correct: true,
    performedAtOrder: order,
    ...o,
  });
  const steps = [
    st("s1", 1, {
      critical: true,
      startedAt: "2026-10-01T09:00:00Z",
      endedAt: "2026-10-01T09:10:00Z",
    }),
    st("s2", 2, {
      critical: true,
      performedAtOrder: 3,
      startedAt: "2026-10-01T09:10:00Z",
      endedAt: "2026-10-01T09:30:00Z",
    }),
    st("s3", 3, {
      performedAtOrder: 2,
      startedAt: "2026-10-01T09:30:00Z",
      endedAt: "2026-10-01T09:40:00Z",
    }),
  ];
  const r = call("POE-ASMT-012", { steps, timeLimitMin: 30 }, asr);
  assert.deepEqual(
    [r.outcomeIndicator, r.outOfSequence, r.elapsedMin, r.overTime, r.failedCritical],
    ["all_critical_met", ["s2", "s3"], 40, true, []],
  );
  const failed = call(
    "POE-ASMT-012",
    { steps: [steps[0], { ...steps[1], correct: false }, steps[2]] },
    asr,
  );
  assert.deepEqual(
    [failed.outcomeIndicator, failed.failedCritical],
    ["critical_step_failed", ["s2"]],
  );
  const incomplete = call(
    "POE-ASMT-012",
    { steps: [steps[0], { ...steps[1], performed: false }, steps[2]] },
    asr,
  );
  assert.deepEqual(
    [incomplete.outcomeIndicator, incomplete.failedCritical, incomplete.skipped],
    ["incomplete", ["s2"], ["s2"]],
  );
  assert.equal(call("POE-ASMT-012", { steps: [st("a", 1), st("b", 1)] }, asr).problems.length, 1);
  assert.match(
    call(
      "POE-ASMT-012",
      {
        steps: [st("a", 1, { startedAt: "2026-10-01T10:00:00Z", endedAt: "2026-10-01T09:00:00Z" })],
      },
      asr,
    ).problems[0],
    /ends before it starts/,
  );
});

test("POE-ASMT-013: project milestones must total 100%, finish with weight, and completion needs evidence and sign-off", () => {
  const m = (id: string, dueOn: string, weightPct: number, o: any = {}) => ({
    id,
    title: id,
    dueOn,
    weightPct,
    ...o,
  });
  const ms = [
    m("m1", "2026-09-01", 30, { completedOn: "2026-08-30", evidenceId: "e1", signedOffBy: "T1" }),
    m("m2", "2026-10-01", 30),
    m("m3", "2026-11-01", 40),
  ];
  const r = call(
    "POE-ASMT-013",
    { milestones: ms, asOf: "2026-10-10", projectEnd: "2026-11-30" },
    trn,
  );
  assert.deepEqual(
    [r.valid, r.completedWeightPct, r.nextDue, r.overdue, r.onTrack],
    [true, 30, "2026-11-01", [{ id: "m2", daysLate: 9 }], false],
  );
  const bad = call(
    "POE-ASMT-013",
    {
      milestones: [
        m("a", "2026-12-01", 50, { completedOn: "2026-11-01" }),
        m("b", "2026-12-05", 30),
      ],
      asOf: "2026-10-10",
      projectEnd: "2026-11-30",
    },
    trn,
  );
  assert.equal(bad.problems.length, 4);
  assert.equal(bad.completedWeightPct, 0);
  assert.match(
    call(
      "POE-ASMT-013",
      {
        milestones: [m("a", "2026-10-20", 90), m("b", "2026-10-25", 10)],
        asOf: "2026-10-10",
        projectEnd: "2026-11-30",
      },
      trn,
    ).problems[0],
    /final milestone should carry at least 20%/,
  );
  assert.equal(
    call(
      "POE-ASMT-013",
      { milestones: [m("a", "nope", 100)], asOf: "2026-10-10", projectEnd: "2026-11-30" },
      trn,
    ).valid,
    false,
  );
});

test("POE-ASMT-014: product review compares measured dimensions with tolerances; unmeasured is incomplete, never a pass", () => {
  const dims = [
    { id: "d1", label: "Length", nominal: 50, tolerance: 0.1, measured: 50.05, unit: "mm" },
    { id: "d2", label: "Bore", nominal: 20, tolerance: 0.05, measured: 20.2, unit: "mm" },
    { id: "d3", label: "Depth", nominal: 5, tolerance: 0.1, unit: "mm" },
  ];
  const r = call(
    "POE-ASMT-014",
    {
      dimensions: dims,
      finishChecks: [
        { id: "f1", label: "Burrs", passed: true },
        { id: "f2", label: "Paint", passed: false },
        { id: "f3", label: "Marks" },
      ],
    },
    asr,
  );
  assert.deepEqual(
    [r.indicative, r.failedDimensions, r.unmeasured, r.failedFinishChecks, r.dimensions[0]],
    [
      "does_not_meet_specification",
      ["d2"],
      ["d3"],
      ["f2"],
      { id: "d1", deviation: 0.05, withinTolerance: true },
    ],
  );
  assert.equal(
    call(
      "POE-ASMT-014",
      { dimensions: [dims[0]], finishChecks: [{ id: "f1", label: "x", passed: true }] },
      asr,
    ).indicative,
    "meets_specification",
  );
  assert.equal(
    call("POE-ASMT-014", { dimensions: [dims[0], dims[2]], finishChecks: [] }, asr).indicative,
    "incomplete_review",
  );
  assert.equal(
    call(
      "POE-ASMT-014",
      { dimensions: [dims[0]], finishChecks: [{ id: "f", label: "x", passed: false }] },
      asr,
    ).indicative,
    "does_not_meet_specification",
  );
  assert.equal(
    call("POE-ASMT-014", { dimensions: [dims[0]], finishChecks: [{ id: "f", label: "x" }] }, asr)
      .indicative,
    "incomplete_review",
  );
});

test("POE-ASMT-016: portfolio-method suitability needs volume, variety, direct evidence, coverage and authentication", () => {
  const it = (
    id: string,
    criterionIds: string[],
    kind: string,
    direct: boolean,
    authenticated: boolean,
  ) => ({ id, criterionIds, kind, direct, authenticated });
  const items = [
    it("i1", ["c1"], "photo", true, true),
    it("i2", ["c1"], "report", false, false),
    it("i3", ["c2"], "video", true, false),
  ];
  const rule = {
    minItems: 4,
    minDistinctKinds: 3,
    minDirectPct: 70,
    requireAuthenticationInterviewAbovePct: 30,
  };
  const r = call("POE-ASMT-016", { items, criterionIds: ["c1", "c2", "c3"], rule }, asr);
  assert.deepEqual(
    [
      r.suitable,
      r.problems.length,
      r.directPct,
      r.criteriaWithOneItem,
      r.authenticationInterviewNeeded,
      r.unauthenticatedItems,
    ],
    [false, 3, 66.7, ["c2"], true, ["i2", "i3"]],
  );
  const ok = call(
    "POE-ASMT-016",
    {
      items,
      criterionIds: ["c1", "c2"],
      rule: { ...rule, minItems: 3, minDirectPct: 60, requireAuthenticationInterviewAbovePct: 80 },
    },
    asr,
  );
  assert.deepEqual([ok.suitable, ok.authenticationInterviewNeeded], [true, false]);
  assert.equal(
    call("POE-ASMT-016", { items: [], criterionIds: ["c1"], rule }, asr)
      .authenticationInterviewNeeded,
    false,
  );
});

test("POE-ASMT-017: workplace assessment readiness needs approvals, agreements, induction, visits and assessor-seen evidence", () => {
  const plan = {
    learnerId: "L1",
    assessorId: "A1",
    employerApproved: true,
    supervisorAuthorised: true,
    learnerAgreementSigned: true,
    employerAgreementSigned: true,
    threeWayMeetingOn: "2026-10-01",
    plannedVisits: 3,
    minVisits: 2,
    supervisorEvidenceItems: 2,
    assessorObservedItems: 4,
    maxSupervisorOnlySharePct: 40,
    safetyInductionDone: true,
  };
  assert.deepEqual(call("POE-ASMT-017", { plan }, asr), {
    ready: true,
    blockers: [],
    warnings: [],
    supervisorOnlySharePct: 33.3,
  });
  const bad = call(
    "POE-ASMT-017",
    {
      plan: {
        ...plan,
        employerApproved: false,
        supervisorAuthorised: false,
        learnerAgreementSigned: false,
        employerAgreementSigned: false,
        safetyInductionDone: false,
        plannedVisits: 1,
        supervisorEvidenceItems: 5,
        assessorObservedItems: 1,
        assessorId: "L1",
        threeWayMeetingOn: undefined,
      },
    },
    asr,
  );
  assert.equal(bad.blockers.length, 8);
  assert.equal(bad.warnings.length, 1);
  assert.equal(bad.supervisorOnlySharePct, 83.3);
  assert.equal(
    call(
      "POE-ASMT-017",
      { plan: { ...plan, supervisorEvidenceItems: 0, assessorObservedItems: 0 } },
      asr,
    ).supervisorOnlySharePct,
    0,
  );
});

test("POE-ASMT-018: simulation is allowed only where policy permits, within the share limit, with realism checks and an assessor present", () => {
  const policy = {
    unitCode: "U1",
    simulationPermitted: true,
    maxSimulatedPct: 30,
    realismChecklist: ["real forms", "time pressure"],
    requiresRealWorkCriteria: ["c5"],
  };
  const criteria = ["c1", "c2", "c3", "c4", "c5"];
  assert.deepEqual(
    call(
      "POE-ASMT-018",
      {
        policy,
        criteria,
        plannedSimulated: ["c1"],
        realismConfirmed: ["real forms", "time pressure"],
        assessorOnSite: true,
      },
      asr,
    ),
    { permitted: true, reasons: [], simulatedPct: 20, mustUseRealWork: [], realismGaps: [] },
  );
  const bad = call(
    "POE-ASMT-018",
    {
      policy,
      criteria,
      plannedSimulated: ["c1", "c2", "c5", "zz"],
      realismConfirmed: ["real forms"],
      assessorOnSite: false,
    },
    asr,
  );
  assert.deepEqual(
    [bad.permitted, bad.reasons.length, bad.simulatedPct, bad.mustUseRealWork, bad.realismGaps],
    [false, 5, 60, ["c5"], ["time pressure"]],
  );
  assert.match(
    call(
      "POE-ASMT-018",
      {
        policy: { ...policy, simulationPermitted: false },
        criteria,
        plannedSimulated: ["c1"],
        realismConfirmed: [],
        assessorOnSite: true,
      },
      asr,
    ).reasons[0],
    /not permitted for unit U1/,
  );
  assert.equal(
    call(
      "POE-ASMT-018",
      {
        policy: { ...policy, simulationPermitted: false },
        criteria,
        plannedSimulated: [],
        realismConfirmed: [],
        assessorOnSite: false,
      },
      asr,
    ).permitted,
    true,
  );
});

test("POE-ASMT-027: observation records need the observer, times, a note for every gap and both signatures", () => {
  const rec = {
    id: "OB1",
    learnerId: "L1",
    observerId: "A1",
    startedAt: "2026-10-01T09:00:00Z",
    endedAt: "2026-10-01T10:00:00Z",
    setting: "workshop",
    items: [
      { criterionId: "c1", result: "observed" },
      { criterionId: "c2", result: "not_observed", note: "Task not reached in time" },
    ],
    observerSigned: true,
    learnerAcknowledged: true,
  };
  const ok = call("POE-ASMT-027", { record: rec, criterionIds: ["c1", "c2"] }, asr);
  assert.deepEqual(
    [ok.valid, ok.observed, ok.notObserved, ok.durationMin],
    [true, ["c1"], ["c2"], 60],
  );
  const bad = call(
    "POE-ASMT-027",
    {
      record: {
        ...rec,
        items: [
          { criterionId: "c1", result: "observed" },
          { criterionId: "c1", result: "observed" },
          { criterionId: "c9", result: "not_observed" },
        ],
        observerSigned: false,
        learnerAcknowledged: false,
      },
      criterionIds: ["c1", "c2"],
    },
    asr,
  );
  assert.equal(bad.problems.length, 6);
  assert.match(
    call(
      "POE-ASMT-027",
      { record: rec, criterionIds: ["c1", "c2"] },
      actor("A2", "internal_assessor"),
    ).problems[0],
    /completed by the observer/,
  );
  assert.match(
    call(
      "POE-ASMT-027",
      { record: { ...rec, endedAt: "2026-10-01T08:00:00Z" }, criterionIds: ["c1", "c2"] },
      asr,
    ).problems[0],
    /ended before it started/,
  );
  throws(
    () => call("POE-ASMT-027", { record: { ...rec, startedAt: "bad" }, criterionIds: [] }, asr),
    /valid dates/,
  );
});

test("POE-ASMT-028: product checklist - critical items, weights, thresholds and notes for misses", () => {
  const i = (id: string, met: boolean | undefined, o: any = {}) => ({
    id,
    label: id,
    critical: false,
    met,
    ...o,
  });
  const items = [
    i("i1", true, { critical: true, weight: 2 }),
    i("i2", true),
    i("i3", false, { note: "misaligned" }),
  ];
  assert.deepEqual(call("POE-ASMT-028", { items, thresholdPct: 70 }, asr), {
    complete: true,
    unanswered: [],
    criticalFailures: [],
    scorePct: 75,
    indicative: "meets_checklist",
    notesMissing: [],
  });
  assert.equal(
    call("POE-ASMT-028", { items, thresholdPct: 80 }, asr).indicative,
    "does_not_meet_checklist",
  );
  const crit = call(
    "POE-ASMT-028",
    { items: [i("i1", false, { critical: true }), i("i2", true)], thresholdPct: 10 },
    asr,
  );
  assert.deepEqual(
    [crit.indicative, crit.criticalFailures, crit.notesMissing],
    ["does_not_meet_checklist", ["i1"], ["i1"]],
  );
  assert.deepEqual(
    [
      call("POE-ASMT-028", { items: [i("i1", true), i("i2", undefined)], thresholdPct: 10 }, asr)
        .indicative,
      call("POE-ASMT-028", { items: [i("i1", true), i("i2", undefined)], thresholdPct: 10 }, asr)
        .unanswered,
    ],
    ["incomplete", ["i2"]],
  );
  throws(() => call("POE-ASMT-028", { items: [], thresholdPct: 50 }, asr), /at least one item/);
  throws(() => call("POE-ASMT-028", { items, thresholdPct: 120 }, asr), /between 0 and 100/);
});

test("POE-ASMT-030: VACS checklist reports failing dimensions per criterion and never makes the competence decision", () => {
  const ok = { criterionId: "c1", valid: true, authentic: true, current: true, sufficient: true };
  const r = call(
    "POE-ASMT-030",
    {
      checks: [
        ok,
        { criterionId: "c2", valid: true, authentic: false, current: false, sufficient: true },
      ],
      criterionIds: ["c1", "c2", "c3"],
    },
    asr,
  );
  assert.deepEqual(
    r.perCriterion.map((p: any) => p.failed),
    [[], ["authentic", "current"], ["valid", "authentic", "current", "sufficient"]],
  );
  assert.deepEqual(
    [r.readyCount, r.notReady, r.recommendation, r.finalDecisionMadeBy],
    [1, ["c2", "c3"], "more_evidence_needed", "assessor"],
  );
  assert.equal(
    call("POE-ASMT-030", { checks: [ok], criterionIds: ["c1"] }, asr).recommendation,
    "ready_for_judgement",
  );
});

test("POE-CONT-003: criterion progress is derived from submitted/accepted evidence and rolled up per unit", () => {
  const c = (id: string, unitId: string, required: boolean, minItems: number) => ({
    id,
    unitId,
    code: id.toUpperCase(),
    required,
    minItems,
  });
  const e = (id: string, criterionIds: string[], status: string) => ({ id, criterionIds, status });
  const r = call(
    "POE-CONT-003",
    {
      criteria: [
        c("c1", "U1", true, 2),
        c("c2", "U1", true, 1),
        c("c3", "U2", true, 1),
        c("c4", "U2", false, 1),
        c("c5", "U3", true, 1),
      ],
      evidence: [
        e("e1", ["c1", "c2"], "accepted"),
        e("e2", ["c1"], "submitted"),
        e("e3", ["c3"], "draft"),
        e("e4", ["c3"], "submitted"),
      ],
    },
    stu,
  );
  assert.deepEqual(
    r.rows.map((x: any) => [x.criterionId, x.progress, x.items, x.accepted]),
    [
      ["c1", "sufficient", 2, 1],
      ["c2", "accepted", 1, 1],
      ["c3", "sufficient", 1, 0],
      ["c4", "not_started", 0, 0],
      ["c5", "not_started", 0, 0],
    ],
  );
  assert.deepEqual(r.byUnit, {
    U1: { total: 2, sufficient: 2, pct: 100 },
    U2: { total: 2, sufficient: 1, pct: 50 },
    U3: { total: 1, sufficient: 0, pct: 0 },
  });
  assert.deepEqual(r.nextRequiredGaps, ["C5"]);
  assert.equal(
    call(
      "POE-CONT-003",
      { criteria: [c("c1", "U1", true, 3)], evidence: [e("e1", ["c1"], "submitted")] },
      stu,
    ).rows[0].progress,
    "in_progress",
  );
});
