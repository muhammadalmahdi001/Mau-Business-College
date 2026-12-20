import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
const asr = actor("A1", "internal_assessor");
const trn = actor("T1", "trainer");
const stu = actor("L1", "student");
const sys = actor("S1", "system_admin");
const qa = actor("Q1", "qa_officer");
const sup = actor("S9", "attachment_supervisor");
const emp = actor("ER1", "employer_rep");
const rpl = actor("R1", "rpl_assessor");
const co = actor("C1", "programme_coordinator");
const H = (c: string) => c.repeat(64);

test("POE-WORK-001: evidence links to a placement only for the same learner, during the placement, unless terminated", () => {
  const placement = {
    id: "PL1",
    learnerId: "L1",
    employerId: "E1",
    start: "2026-09-01",
    end: "2026-09-30",
    status: "active",
  };
  const ev = (collectedAt: string, learnerId = "L1") => ({ id: "E", learnerId, collectedAt });
  assert.deepEqual(call("POE-WORK-001", { evidence: ev("2026-09-10T08:00:00Z"), placement }, stu), {
    linkable: true,
    problems: [],
    dayOfPlacement: 10,
    daysFromEdge: 9,
  });
  const early = call("POE-WORK-001", { evidence: ev("2026-08-25T00:00:00Z"), placement }, stu);
  assert.deepEqual(
    [early.linkable, early.problems, early.dayOfPlacement],
    [false, ["evidence was collected 7 day(s) before the placement started"], null],
  );
  assert.match(
    call("POE-WORK-001", { evidence: ev("2026-10-05T00:00:00Z"), placement }, stu).problems[0],
    /5 day\(s\) after the placement ended/,
  );
  assert.equal(
    call("POE-WORK-001", { evidence: ev("2026-08-25T00:00:00Z"), placement, graceDays: 7 }, stu)
      .linkable,
    true,
  );
  assert.match(
    call("POE-WORK-001", { evidence: ev("2026-09-10", "L2"), placement }, stu).problems[0],
    /different learner/,
  );
  assert.match(
    call(
      "POE-WORK-001",
      { evidence: ev("2026-09-10"), placement: { ...placement, status: "terminated" } },
      stu,
    ).problems[0],
    /terminated/,
  );
  assert.deepEqual(call("POE-WORK-001", { evidence: ev("nonsense"), placement }, stu).problems, [
    "a date is invalid",
  ]);
});

test("POE-WORK-002: employer link requires approval in force on the evidence date, no suspension and qualification scope", () => {
  const emp1 = {
    employerId: "E1",
    approved: true,
    approvalRef: "EMP-1",
    approvedFrom: "2026-01-01",
    approvedTo: "2026-12-31",
    scopeQualificationIds: ["Q1"],
  };
  assert.deepEqual(
    call(
      "POE-WORK-002",
      { employer: emp1, evidenceDate: "2026-09-01", qualificationId: "Q1" },
      asr,
    ),
    { linkable: true, reasons: [] },
  );
  assert.deepEqual(
    call(
      "POE-WORK-002",
      { employer: { ...emp1, approved: false }, evidenceDate: "2026-09-01", qualificationId: "Q1" },
      asr,
    ).reasons,
    ["the employer is not approved"],
  );
  assert.match(
    call("POE-WORK-002", { employer: emp1, evidenceDate: "2025-12-31", qualificationId: "Q1" }, asr)
      .reasons[0],
    /before the employer was approved/,
  );
  assert.match(
    call("POE-WORK-002", { employer: emp1, evidenceDate: "2027-01-02", qualificationId: "Q1" }, asr)
      .reasons[0],
    /after the approval ended/,
  );
  assert.match(
    call(
      "POE-WORK-002",
      {
        employer: { ...emp1, suspendedOn: "2026-08-01" },
        evidenceDate: "2026-09-01",
        qualificationId: "Q1",
      },
      asr,
    ).reasons[0],
    /suspended/,
  );
  assert.match(
    call("POE-WORK-002", { employer: emp1, evidenceDate: "2026-09-01", qualificationId: "Q9" }, asr)
      .reasons[0],
    /not approved for this qualification/,
  );
  assert.match(
    call(
      "POE-WORK-002",
      {
        employer: { ...emp1, approvalRef: " " },
        evidenceDate: "2026-09-01",
        qualificationId: "Q1",
      },
      asr,
    ).reasons[0],
    /no reference/,
  );
});

test("POE-WORK-006: activity logs respect daily/weekly caps, no future/duplicate days, and report stale unsigned entries", () => {
  const e = (date: string, hours: number, o: any = {}) => ({
    date,
    hours,
    taskCodes: ["T1"],
    ...o,
  });
  const base = { asOf: "2026-10-22", maxHoursPerDay: 10, maxHoursPerWeek: 40, signWithinDays: 7 };
  const ok = call(
    "POE-WORK-006",
    {
      ...base,
      entries: [
        e("2026-10-05", 8, { supervisorSignedOn: "2026-10-06" }),
        e("2026-10-06", 8, { supervisorSignedOn: "2026-10-07" }),
        e("2026-10-07", 8),
        e("2026-10-08", 8),
      ],
    },
    stu,
  );
  assert.deepEqual(
    [ok.totalHours, ok.weeks, ok.problems, ok.unsignedOlderThanLimit, ok.signedSharePct],
    [
      32,
      [{ weekStart: "2026-10-05", hours: 32, entries: 4 }],
      [],
      ["2026-10-07", "2026-10-08"],
      50,
    ],
  );
  const wk = call(
    "POE-WORK-006",
    { ...base, entries: ["12", "13", "14", "15", "16"].map((d) => e("2026-10-" + d, 9)) },
    stu,
  );
  assert.deepEqual(wk.problems, ["week of 2026-10-12: 45 hours exceeds 40"]);
  assert.equal(
    call(
      "POE-WORK-006",
      {
        ...base,
        entries: [e("2026-11-01", 12, { taskCodes: [], supervisorSignedOn: "2026-10-01" })],
      },
      stu,
    ).problems.length,
    4,
  );
  assert.match(
    call("POE-WORK-006", { ...base, entries: [e("2026-10-05", 4), e("2026-10-05", 4)] }, stu)
      .problems[0],
    /two entries for the same day/,
  );
  assert.equal(call("POE-WORK-006", { ...base, entries: [] }, stu).signedSharePct, 0);
});

test("POE-WORK-008: supervisors record what they saw; competence judgements are refused and left to the assessor", () => {
  const i = (id: string, scope: string, result?: string, note?: string) => ({
    id,
    label: id,
    scope,
    result,
    note,
  });
  const r = call(
    "POE-WORK-008",
    {
      supervisorId: "S9",
      authorisedScopes: ["observe", "rate_competence"],
      items: [
        i("i1", "observe", "seen"),
        i("i2", "observe", "not_seen"),
        i("i3", "observe", "not_seen", "Was on leave that day"),
        i("i4", "rate_competence", "seen"),
        i("i5", "observe"),
      ],
    },
    sup,
  );
  assert.deepEqual(
    [r.accepted, r.outstanding, r.forAssessorOnly, r.corroboratesOnly],
    [["i1", "i3"], ["i5"], ["i4"], true],
  );
  assert.deepEqual(
    r.refused.map((x: any) => x.why),
    [
      "explain why it was 'not seen'",
      "judging competence is the assessor's decision, not the supervisor's",
    ],
  );
  throws(
    () =>
      call("POE-WORK-008", { supervisorId: "S8", authorisedScopes: ["observe"], items: [] }, sup),
    /named on it/,
  );
});

test("POE-WORK-009: supervisor feedback needs comments for low ratings, all required areas, and carries corroborating weight", () => {
  const a = (area: string, rating: number, comment?: string) => ({ area, rating, comment });
  const base = {
    supervisorId: "S9",
    overallComment: "Reliable and improving steadily across the attachment period.",
    periodFrom: "2026-09-01",
    periodTo: "2026-09-30",
  };
  const r = call(
    "POE-WORK-009",
    {
      ...base,
      areas: [
        a("punctuality", 5),
        a("quality", 4),
        a("initiative", 2, "Needs prompting to start tasks"),
      ],
      requiredAreas: ["punctuality", "quality", "initiative"],
    },
    sup,
  );
  assert.deepEqual(
    [r.valid, r.averageRating, r.weakAreas, r.strongAreas, r.weight],
    [true, 3.67, ["initiative"], ["punctuality", "quality"], "corroborating"],
  );
  assert.deepEqual(
    call(
      "POE-WORK-009",
      { ...base, areas: [a("punctuality", 5)], requiredAreas: ["punctuality", "safety"] },
      sup,
    ).problems,
    ["safety: not rated"],
  );
  const bad = call(
    "POE-WORK-009",
    {
      ...base,
      periodTo: "2026-08-01",
      overallComment: "short",
      areas: [a("a", 2), a("a", 3), a("b", 7)],
      requiredAreas: [],
    },
    sup,
  );
  assert.equal(bad.problems.length, 5);
  throws(
    () =>
      call(
        "POE-WORK-009",
        { ...base, areas: [], requiredAreas: [] },
        actor("S8", "attachment_supervisor"),
      ),
    /named on it/,
  );
});

test("POE-WORK-010: employer confirmation must match the placement, name tasks, be signed, and separate team work from individual work", () => {
  const placement = { learnerId: "L1", employerId: "E1", start: "2026-09-01", end: "2026-09-30" };
  const st = (o: any = {}) => ({
    employerRepId: "ER1",
    employerId: "E1",
    learnerId: "L1",
    roleDescription: "Assisted the electrician with installations",
    periodFrom: "2026-09-05",
    periodTo: "2026-09-25",
    tasksPerformed: ["wiring"],
    supervisionLevel: "direct",
    individualWork: true,
    teamSize: 1,
    signedOn: "2026-09-26",
    ...o,
  });
  assert.deepEqual(call("POE-WORK-010", { statement: st(), placement }, emp), {
    valid: true,
    problems: [],
    consistentWithPlacement: true,
    teamWorkNeedsIndividualStatement: false,
  });
  const team = call(
    "POE-WORK-010",
    { statement: st({ teamSize: 4, individualWork: false }), placement },
    emp,
  );
  assert.deepEqual([team.valid, team.teamWorkNeedsIndividualStatement], [true, true]);
  assert.match(
    call("POE-WORK-010", { statement: st({ teamSize: 4 }), placement }, emp).problems[0],
    /team task cannot be confirmed as individual/,
  );
  const bad = call(
    "POE-WORK-010",
    {
      statement: st({
        learnerId: "L2",
        employerId: "E2",
        periodFrom: "2026-08-01",
        roleDescription: "short",
        tasksPerformed: [],
        signedOn: undefined,
      }),
      placement,
    },
    emp,
  );
  assert.deepEqual([bad.problems.length, bad.consistentWithPlacement], [6, false]);
  throws(
    () => call("POE-WORK-010", { statement: st({ employerRepId: "ER2" }), placement }, emp),
    /named on it/,
  );
});

test("POE-WORK-011: only supervisor-confirmed, evidenced completions count toward required workplace tasks", () => {
  const required = [
    { code: "WIRE", label: "Wiring", minTimes: 2, criterionIds: ["c1", "c2"] },
    { code: "TEST", label: "Testing", minTimes: 1, criterionIds: ["c3"] },
    { code: "LABEL", label: "Labelling", minTimes: 1, criterionIds: ["c4"] },
    { code: "CLEAN", label: "Cleanup", minTimes: 1, criterionIds: ["c5"] },
  ];
  const c = (code: string, supervisorConfirmed: boolean, evidenceIds: string[]) => ({
    code,
    completedOn: "2026-09-10",
    supervisorConfirmed,
    evidenceIds,
  });
  const r = call(
    "POE-WORK-011",
    {
      required,
      completed: [
        c("WIRE", true, ["e1"]),
        c("WIRE", false, ["e2"]),
        c("TEST", true, []),
        c("LABEL", true, ["e3"]),
        c("ZZZ", true, ["e4"]),
      ],
    },
    stu,
  );
  assert.deepEqual(
    r.perTask.map((p: any) => [p.code, p.counted, p.status]),
    [
      ["WIRE", 1, "partial"],
      ["TEST", 0, "done_unconfirmed"],
      ["LABEL", 1, "complete"],
      ["CLEAN", 0, "not_done"],
    ],
  );
  assert.deepEqual(
    [r.criteriaWithWorkplaceSupport, r.unrecognisedTasks, r.completePct],
    [["c1", "c2", "c4"], ["ZZZ"], 25],
  );
});

test("POE-WORK-012: confidential employer evidence needs consent, named viewers and redaction before export", () => {
  const ev = (o: any = {}) => ({
    id: "E",
    classification: "employer_confidential",
    employerConsentRef: "LTR-9",
    redactionApplied: false,
    containsPersonalData: true,
    containsCommercialTerms: false,
    ...o,
  });
  const r = call(
    "POE-WORK-012",
    { evidence: ev(), viewerRolesAllowedByEmployer: ["internal_assessor"] },
    asr,
  );
  assert.deepEqual(
    [r.permitted, r.problems, r.viewerRoles, r.exportAllowed, r.requiresRedactionForExport],
    [
      false,
      ["personal or commercial details are present and not redacted"],
      ["internal_assessor"],
      false,
      true,
    ],
  );
  assert.deepEqual(
    [
      call(
        "POE-WORK-012",
        {
          evidence: ev({ redactionApplied: true }),
          viewerRolesAllowedByEmployer: ["internal_assessor"],
        },
        asr,
      ).permitted,
      call(
        "POE-WORK-012",
        {
          evidence: ev({ redactionApplied: true }),
          viewerRolesAllowedByEmployer: ["internal_assessor"],
        },
        asr,
      ).exportAllowed,
    ],
    [true, true],
  );
  const nc = call(
    "POE-WORK-012",
    {
      evidence: ev({ employerConsentRef: undefined, redactionApplied: true }),
      viewerRolesAllowedByEmployer: [],
    },
    asr,
  );
  assert.deepEqual([nc.problems.length, nc.exportAllowed], [2, false]);
  const pub = call(
    "POE-WORK-012",
    { evidence: ev({ classification: "public" }), viewerRolesAllowedByEmployer: [] },
    asr,
  );
  assert.deepEqual(
    [pub.permitted, pub.viewerRoles, pub.requiresRedactionForExport, pub.exportAllowed],
    [true, [], true, false],
  );
});

test("POE-WORK-015: visit reports are validated; open and overdue actions and the next visit date are derived", () => {
  const rep = (o: any = {}) => ({
    visitDate: "2026-10-01",
    assessorId: "A1",
    learnerIds: ["L1"],
    supervisorPresent: true,
    summary: "Learner is progressing well with wiring tasks on site.",
    findings: ["Safe practice observed"],
    actions: [
      { id: "a1", description: "Provide test certificates", ownerId: "S9", dueOn: "2026-10-10" },
      {
        id: "a2",
        description: "Book next visit",
        ownerId: "T1",
        dueOn: "2026-10-30",
        doneOn: "2026-10-05",
      },
    ],
    submittedOn: "2026-10-03",
    ...o,
  });
  const base = { asOf: "2026-10-22", reportWithinDays: 5, visitIntervalDays: 30 };
  assert.deepEqual(call("POE-WORK-015", { report: rep(), ...base }, asr), {
    valid: true,
    problems: [],
    openActions: ["a1"],
    overdueActions: [{ id: "a1", daysLate: 12 }],
    nextVisitSuggestedBy: "2026-10-31",
    reportLateByDays: 0,
  });
  assert.equal(
    call("POE-WORK-015", { report: rep({ submittedOn: "2026-10-10" }), ...base }, asr)
      .reportLateByDays,
    4,
  );
  const bad = call(
    "POE-WORK-015",
    {
      report: rep({
        learnerIds: [],
        summary: "short",
        findings: [],
        supervisorPresent: false,
        actions: [{ id: "x", description: "d", ownerId: "", dueOn: "2026-09-01" }],
      }),
      ...base,
    },
    asr,
  );
  assert.equal(bad.problems.length, 6);
});

test("POE-WORK-020: workplace evidence needs the required approvals in order, on the same file, by people other than the learner, with different assessor and verifier", () => {
  const ev = (step: string, byId: string, at: string, h = "a") => ({
    step,
    byId,
    byRole: "x",
    at,
    evidenceSha256: H(h),
  });
  const events = [
    ev("employer_document", "EMP", "2026-10-01T00:00:00Z"),
    ev("supervisor_confirmation", "S9", "2026-10-03T00:00:00Z"),
    ev("assessor_acceptance", "A1", "2026-10-05T00:00:00Z"),
    ev("verifier_sample", "V1", "2026-10-10T00:00:00Z"),
  ];
  const req = [
    "employer_document",
    "supervisor_confirmation",
    "assessor_acceptance",
    "verifier_sample",
  ];
  assert.deepEqual(call("POE-WORK-020", { events, requiredSteps: req, learnerId: "L1" }, qa), {
    complete: true,
    problems: [],
    missingSteps: [],
    hashStable: true,
    independent: true,
  });
  assert.deepEqual(
    call("POE-WORK-020", { events: events.slice(0, 3), requiredSteps: req, learnerId: "L1" }, qa)
      .missingSteps,
    ["verifier_sample"],
  );
  assert.match(
    call(
      "POE-WORK-020",
      {
        events: [
          { ...events[1], at: "2026-10-01T00:00:00Z" },
          { ...events[0], at: "2026-10-03T00:00:00Z" },
        ],
        requiredSteps: [],
        learnerId: "L1",
      },
      qa,
    ).problems[0],
    /employer_document happened after supervisor_confirmation/,
  );
  assert.match(
    call(
      "POE-WORK-020",
      {
        events: [events[0], { ...events[1], evidenceSha256: H("b") }],
        requiredSteps: [],
        learnerId: "L1",
      },
      qa,
    ).problems[0],
    /file changed/,
  );
  const self = call(
    "POE-WORK-020",
    {
      events: [events[0], ev("supervisor_confirmation", "L1", "2026-10-03T00:00:00Z")],
      requiredSteps: [],
      learnerId: "L1",
    },
    qa,
  );
  assert.deepEqual(
    [self.independent, /cannot approve their own/.test(self.problems[0])],
    [false, true],
  );
  const same = call(
    "POE-WORK-020",
    {
      events: [events[0], events[2], ev("verifier_sample", "A1", "2026-10-10T00:00:00Z")],
      requiredSteps: [],
      learnerId: "L1",
    },
    qa,
  );
  assert.deepEqual(
    [same.independent, same.problems],
    [false, ["the assessor and verifier must be different people"]],
  );
});

test("POE-VBL-004: simulated documents link only when simulated, owned, approved, numbered correctly, complete and unchanged", () => {
  const doc = (o: any = {}) => ({
    id: "d1",
    docType: "invoice",
    docNumber: "INV-0012",
    learnerId: "L1",
    createdAt: "2026-10-01T00:00:00Z",
    contentSha256: H("a"),
    simulated: true,
    fields: { customer: "Acme", total: 1200 },
    ...o,
  });
  const approvedTypes = [
    {
      docType: "invoice",
      numberPattern: "^INV-\\d{4}$",
      requiredFields: ["customer", "total"],
      criterionIds: ["c1", "c2"],
    },
  ];
  const ok = call(
    "POE-VBL-004",
    { doc: doc(), expectedLearnerId: "L1", approvedTypes, recomputedSha256: H("a") },
    trn,
  );
  assert.deepEqual(
    [ok.linkable, ok.criteriaSuggested, ok.evidenceKind, ok.sourceKey.length],
    [true, ["c1", "c2"], "simulated_business_document", 20],
  );
  const bad = call(
    "POE-VBL-004",
    {
      doc: doc({
        simulated: false,
        learnerId: "L2",
        docNumber: "X1",
        fields: { customer: "", total: 5 },
      }),
      expectedLearnerId: "L1",
      approvedTypes,
      recomputedSha256: H("b"),
    },
    trn,
  );
  assert.deepEqual([bad.linkable, bad.problems.length, bad.criteriaSuggested], [false, 5, []]);
  assert.match(
    call(
      "POE-VBL-004",
      { doc: doc({ docType: "memo" }), expectedLearnerId: "L1", approvedTypes },
      trn,
    ).problems[0],
    /not approved as evidence/,
  );
});

test("POE-VBL-006: meeting evidence is suggested from what each learner did; role duties and meeting basics are enforced", () => {
  const p = (
    learnerId: string,
    role: string,
    contributions: number,
    actionsTaken: number,
    minutesWritten?: boolean,
  ) => ({ learnerId, role, contributions, actionsTaken, minutesWritten });
  const base = { minContributions: 3, minActions: 1, minDurationMin: 30 };
  const r = call(
    "POE-VBL-006",
    {
      meeting: {
        id: "m",
        durationMin: 45,
        agendaItems: 4,
        minutesRecorded: true,
        participants: [
          p("L1", "chair", 5, 2),
          p("L2", "secretary", 3, 1, true),
          p("L3", "member", 1, 0),
        ],
      },
      ...base,
    },
    trn,
  );
  assert.deepEqual(
    r.perLearner.map((x: any) => [x.learnerId, x.communication, x.teamwork, x.reasons.length]),
    [
      ["L1", true, true, 0],
      ["L2", true, true, 0],
      ["L3", false, false, 2],
    ],
  );
  assert.equal(r.meetingValid, true);
  const weak = call(
    "POE-VBL-006",
    {
      meeting: {
        id: "m",
        durationMin: 10,
        agendaItems: 1,
        minutesRecorded: false,
        participants: [p("L1", "member", 5, 2), p("L2", "secretary", 5, 2, false)],
      },
      ...base,
    },
    trn,
  );
  assert.equal(weak.problems.length, 4);
  assert.deepEqual(
    [weak.perLearner[1].communication, weak.perLearner[1].teamwork, weak.perLearner[0].teamwork],
    [false, false, false],
  );
});

test("POE-VBL-007: presentation/report criteria are suggested only when format limits are met and an assessor has reviewed", () => {
  const rubric = [
    { criterionId: "c1", score: 8, max: 10 },
    { criterionId: "c2", score: 5, max: 10 },
    { criterionId: "c3", score: 9, max: 10 },
  ];
  const base = {
    kind: "presentation",
    durationMin: 12,
    rubric,
    passFraction: 0.7,
    limits: { minDurationMin: 10, maxDurationMin: 15, minWords: 1000 },
    assessorReviewed: true,
  };
  const r = call("POE-VBL-007", base, trn);
  assert.deepEqual(
    [r.suggestedCriteria, r.notYetShown, r.formatProblems, r.overallPct, r.needsAssessorReview],
    [["c1", "c3"], ["c2"], [], 73.3, false],
  );
  assert.deepEqual(
    [
      call("POE-VBL-007", { ...base, assessorReviewed: false }, trn).suggestedCriteria,
      call("POE-VBL-007", { ...base, assessorReviewed: false }, trn).needsAssessorReview,
    ],
    [[], true],
  );
  assert.match(
    call("POE-VBL-007", { ...base, durationMin: 20 }, trn).formatProblems[0],
    /maximum 15/,
  );
  assert.match(
    call("POE-VBL-007", { ...base, durationMin: undefined }, trn).formatProblems[0],
    /duration not recorded/,
  );
  assert.match(
    call("POE-VBL-007", { ...base, kind: "report", wordCount: 900 }, trn).formatProblems[0],
    /minimum 1000/,
  );
  assert.equal(
    call("POE-VBL-007", { ...base, kind: "report", wordCount: 1200 }, trn).suggestedCriteria.length,
    2,
  );
});

test("POE-VBL-008: role-plays link only to approved tasks and scenarios with an assessor observing; they never decide competence", () => {
  const rec = (o: any = {}) => ({
    id: "rp1",
    taskId: "T1",
    learnerId: "L1",
    role: "cashier",
    counterpartRole: "customer",
    observerId: "A1",
    observerIsAssessor: true,
    recorded: true,
    scenarioHash: "h1",
    scores: [
      { criterionId: "c1", met: true },
      { criterionId: "c2", met: false },
    ],
    ...o,
  });
  const approvedTasks = [
    { taskId: "T1", scenarioHash: "h1", roles: ["cashier", "manager"], criterionIds: ["c1", "c2"] },
  ];
  assert.deepEqual(call("POE-VBL-008", { record: rec(), approvedTasks }, trn), {
    linkable: true,
    problems: [],
    criteriaMet: ["c1"],
    criteriaNotMet: ["c2"],
    demonstratesCompetence: false,
  });
  assert.equal(
    call(
      "POE-VBL-008",
      {
        record: rec({
          taskId: "X",
          observerId: undefined,
          observerIsAssessor: false,
          recorded: false,
        }),
        approvedTasks,
      },
      trn,
    ).problems.length,
    4,
  );
  assert.equal(
    call(
      "POE-VBL-008",
      {
        record: rec({
          scenarioHash: "h2",
          role: "janitor",
          scores: [{ criterionId: "c9", met: true }],
          observerId: "L1",
        }),
        approvedTasks,
      },
      trn,
    ).problems.length,
    4,
  );
});

test("POE-VBL-009: customer-service metrics become criterion suggestions only with enough interactions and every indicator met", () => {
  const x = (
    id: string,
    firstResponseSec: number,
    resolved: boolean,
    satisfaction: number | undefined,
    scriptDeviations: number,
  ) => ({ id, firstResponseSec, resolved, satisfaction, scriptDeviations });
  const thresholds = {
    maxFirstResponseSec: 60,
    minResolvedPct: 80,
    minAvgSatisfaction: 4,
    maxDeviationsPerInteraction: 1,
    minInteractions: 4,
  };
  const good = [
    x("1", 30, true, 4, 0),
    x("2", 40, true, 5, 1),
    x("3", 50, true, 4, 1),
    x("4", 60, true, 4, 0),
    x("5", 70, false, 5, 2),
  ];
  const r = call("POE-VBL-009", { interactions: good, thresholds, criterionIds: ["c1"] }, trn);
  assert.deepEqual(
    [
      r.interactions,
      r.resolvedPct,
      r.avgFirstResponseSec,
      r.avgSatisfaction,
      r.sufficientVolume,
      r.suggestedCriteria,
      r.indicators.every((i: any) => i.met),
    ],
    [5, 80, 50, 4.4, true, ["c1"], true],
  );
  assert.deepEqual(
    call("POE-VBL-009", { interactions: good.slice(0, 3), thresholds, criterionIds: ["c1"] }, trn)
      .suggestedCriteria,
    [],
  );
  assert.equal(
    call(
      "POE-VBL-009",
      {
        interactions: [
          x("1", 30, true, 4, 0),
          x("2", 30, false, 4, 0),
          x("3", 30, false, 4, 0),
          x("4", 30, true, 4, 0),
          x("5", 30, true, 4, 0),
        ],
        thresholds,
        criterionIds: ["c1"],
      },
      trn,
    ).indicators[1].met,
    false,
  );
  const nosat = call(
    "POE-VBL-009",
    {
      interactions: good.map((g) => ({ ...g, satisfaction: undefined })),
      thresholds,
      criterionIds: ["c1"],
    },
    trn,
  );
  assert.deepEqual(
    [nosat.avgSatisfaction, nosat.indicators[2].met, nosat.suggestedCriteria],
    [null, false, []],
  );
  const none = call("POE-VBL-009", { interactions: [], thresholds, criterionIds: ["c1"] }, trn);
  assert.deepEqual([none.resolvedPct, none.indicators.some((i: any) => i.met)], [0, false]);
});

test("POE-VBL-012: demonstrations link when approved, owned, watched by an assessor, recorded and checked; critical steps reported separately", () => {
  const d = (o: any = {}) => ({
    id: "d1",
    learnerId: "L1",
    taskId: "T1",
    performedAt: "2026-10-01T10:00:00Z",
    assessorId: "A1",
    assessorObservedLive: true,
    recordingSha256: H("a"),
    checklistComplete: true,
    steps: [
      { id: "s1", correct: true, critical: true },
      { id: "s2", correct: false, critical: false },
    ],
    ...o,
  });
  const r = call(
    "POE-VBL-012",
    { demo: d(), approvedTaskIds: ["T1"], expectedLearnerId: "L1" },
    trn,
  );
  assert.deepEqual(
    [r.linkable, r.criticalMet, r.evidence],
    [
      true,
      true,
      { kind: "practical_demonstration", source: "vbl", simulated: true, externalId: "vbl:d1:L1" },
    ],
  );
  const crit = call(
    "POE-VBL-012",
    {
      demo: d({ steps: [{ id: "s1", correct: false, critical: true }] }),
      approvedTaskIds: ["T1"],
      expectedLearnerId: "L1",
    },
    trn,
  );
  assert.deepEqual([crit.linkable, crit.criticalMet], [true, false]);
  const bad = call(
    "POE-VBL-012",
    {
      demo: d({
        taskId: "X",
        learnerId: "L2",
        assessorObservedLive: false,
        assessorId: "L2",
        recordingSha256: undefined,
        checklistComplete: false,
      }),
      approvedTaskIds: ["T1"],
      expectedLearnerId: "L1",
    },
    trn,
  );
  assert.deepEqual([bad.linkable, bad.problems.length, bad.evidence], [false, 6, null]);
});

test("POE-VBL-014: source timestamps are validated and preserved apart from ingest time", () => {
  const t = (o: any = {}) => ({
    activityId: "a1",
    sourceStartedAt: "2026-10-20T09:00:00Z",
    sourceCompletedAt: "2026-10-20T10:00:00Z",
    sourceSystemClock: "2026-10-20T10:30:00Z",
    ingestedAt: "2026-10-20T10:31:00Z",
    sourceSystem: "VBL",
    sourceVersion: "2.1",
    ...o,
  });
  const base = { maxIngestLagHours: 24, maxClockSkewMin: 5 };
  const r = call("POE-VBL-014", { times: t(), ...base }, sys);
  assert.deepEqual(
    [r.trustworthy, r.ingestLagMin, r.preserved],
    [
      true,
      31,
      {
        sourceStartedAt: "2026-10-20T09:00:00Z",
        sourceCompletedAt: "2026-10-20T10:00:00Z",
        sourceSystem: "VBL",
        sourceVersion: "2.1",
        ingestedAt: "2026-10-20T10:31:00Z",
      },
    ],
  );
  assert.match(
    call("POE-VBL-014", { times: t({ sourceCompletedAt: "2026-10-20T08:00:00Z" }), ...base }, sys)
      .problems[0],
    /completed before it started/,
  );
  assert.match(
    call(
      "POE-VBL-014",
      { times: t({ ingestedAt: "2026-10-20T09:30:00Z", sourceSystemClock: undefined }), ...base },
      sys,
    ).problems[0],
    /ingested before the activity completed/,
  );
  assert.match(
    call(
      "POE-VBL-014",
      { times: t({ ingestedAt: "2026-10-22T10:00:00Z", sourceSystemClock: undefined }), ...base },
      sys,
    ).problems[0],
    /ingest lag of 48 hours exceeds 24/,
  );
  assert.match(
    call("POE-VBL-014", { times: t({ sourceSystemClock: "2026-10-20T09:31:00Z" }), ...base }, sys)
      .problems[0],
    /60 minutes/,
  );
  assert.match(
    call("POE-VBL-014", { times: t({ sourceSystem: " " }), ...base }, sys).problems[0],
    /not named/,
  );
  const inv = call("POE-VBL-014", { times: t({ ingestedAt: "x" }), ...base }, sys);
  assert.deepEqual([inv.problems[0], inv.ingestLagMin], ["a timestamp is invalid", null]);
});

test("POE-VBL-016: an automatic VBL pass never counts as competence where demonstrated competence is required, until a named assessor reviews", () => {
  const policies = [
    { taskId: "T1", requiresDemonstratedCompetence: true, assessorReviewed: false },
    { taskId: "T2", requiresDemonstratedCompetence: false },
    {
      taskId: "T3",
      requiresDemonstratedCompetence: true,
      assessorReviewed: true,
      reviewedBy: "A1",
    },
  ];
  const res = [
    ["a1", "T1", 90, true],
    ["a2", "T2", 95, true],
    ["a3", "T1", 40, false],
    ["a4", "T3", 80, true],
    ["a5", "T9", 85, true],
  ].map(([activityId, taskId, autoScore, autoPass]) => ({
    activityId,
    taskId,
    autoScore,
    autoPass,
  }));
  const r = call("POE-VBL-016", { results: res, policies, learnerId: "L1" }, asr);
  assert.deepEqual(
    r.decisions.map((d: any) => [d.activityId, d.status, d.mayCountAsCompetence]),
    [
      ["a1", "pending_assessor_review", false],
      ["a2", "auto_accepted_as_supporting", false],
      ["a3", "auto_failed", false],
      ["a4", "assessor_reviewed", true],
      ["a5", "pending_assessor_review", false],
    ],
  );
  assert.match(r.decisions[4].reason, /no policy/);
  assert.equal(
    call("POE-VBL-016", { results: [res[3]], policies, learnerId: "A1" }, asr).decisions[0]
      .mayCountAsCompetence,
    false,
  );
});

test("POE-VBL-020: ingestion skips repeats, accepts new and higher-versioned records and flags conflicting content or owners", () => {
  const existing = [{ activityId: "act1", learnerId: "L1", payloadSha256: H("a"), version: 1 }];
  const rec = (activityId: string, learnerId: string, h: string, version?: number) => ({
    activityId,
    learnerId,
    payloadSha256: H(h),
    completedAt: "2026-10-20T00:00:00Z",
    version,
  });
  const r = call(
    "POE-VBL-020",
    {
      incoming: [
        rec("act1", "L1", "a"),
        rec("act2", "L1", "b"),
        rec("act2", "L1", "b"),
        rec("act3", "L1", "c"),
      ],
      existing,
    },
    sys,
  );
  assert.deepEqual(
    [
      r.accept.map((x: any) => x.activityId),
      r.skipAlreadyIngested,
      r.skipDuplicateInBatch,
      r.conflicts,
    ],
    [["act2", "act3"], ["act1"], ["act2"], []],
  );
  const up = call("POE-VBL-020", { incoming: [rec("act1", "L1", "c", 2)], existing }, sys);
  assert.deepEqual(
    [up.supersedes, up.accept.length],
    [[{ activityId: "act1", fromVersion: 1, toVersion: 2 }], 1],
  );
  assert.match(
    call("POE-VBL-020", { incoming: [rec("act1", "L1", "c")], existing }, sys).conflicts[0].reason,
    /version is not higher/,
  );
  assert.match(
    call("POE-VBL-020", { incoming: [rec("act1", "L2", "a")], existing }, sys).conflicts[0].reason,
    /different learner/,
  );
});

test("POE-RPL-002: RPL pathway eligibility follows the policy in force: offered, enough experience, within the unit cap", () => {
  const policy = {
    policyRef: "RPL-P1",
    version: "2",
    effectiveFrom: "2026-01-01",
    pathways: [
      { pathway: "portfolio", minExperienceMonths: 24, maxUnitsPct: 50, qualificationIds: ["Q1"] },
      {
        pathway: "challenge_test",
        minExperienceMonths: 12,
        maxUnitsPct: 30,
        qualificationIds: ["Q1"],
      },
    ],
  };
  const base = {
    policy,
    pathway: "portfolio",
    qualificationId: "Q1",
    totalUnits: 8,
    unitsRequested: 4,
    experienceMonths: 30,
    asOf: "2026-10-22",
  };
  assert.deepEqual(call("POE-RPL-002", base, rpl), {
    eligible: true,
    reasons: [],
    policyRef: "RPL-P1@2",
    maxUnitsAllowed: 4,
  });
  assert.match(
    call("POE-RPL-002", { ...base, unitsRequested: 5 }, rpl).reasons[0],
    /at most 4 \(50% of 8\)/,
  );
  assert.match(call("POE-RPL-002", { ...base, experienceMonths: 10 }, rpl).reasons[0], /needs 24/);
  const none = call("POE-RPL-002", { ...base, pathway: "hybrid" }, rpl);
  assert.deepEqual([none.eligible, none.maxUnitsAllowed, none.reasons.length], [false, 0, 1]);
  assert.match(
    call("POE-RPL-002", { ...base, asOf: "2025-12-01" }, rpl).reasons[0],
    /not yet in force/,
  );
});

test("POE-RPL-006: work samples must be current, authenticated, linked to criteria and (for others' work) backed by a referee", () => {
  const s = (id: string, producedOn: string, o: any = {}) => ({
    id,
    title: id,
    producedOn,
    producedFor: "employer",
    authenticityStatement: true,
    referee: { name: "Mr K", contact: "boss@firm.co.ke" },
    criterionIds: ["c1"],
    sizeBytes: 100,
    ...o,
  });
  const r = call(
    "POE-RPL-006",
    {
      asOf: "2026-10-22",
      maxAgeYears: 5,
      samples: [
        s("s1", "2025-06-01"),
        s("s2", "2022-01-01", { criterionIds: ["c2"] }),
        s("s3", "2025-01-01", {
          producedFor: "self_employed",
          referee: undefined,
          criterionIds: ["c3", "c1"],
        }),
        s("s4", "2018-01-01"),
        s("s5", "2025-01-01", { authenticityStatement: false }),
        s("s6", "2025-01-01", { criterionIds: [] }),
        s("s7", "2025-01-01", { referee: undefined }),
        s("s8", "2027-01-01"),
      ],
    },
    rpl,
  );
  assert.deepEqual(r.usable, [
    { id: "s1", weight: "strong" },
    { id: "s2", weight: "moderate" },
    { id: "s3", weight: "weak" },
  ]);
  assert.deepEqual(
    r.rejected.map((x: any) => x.why),
    [
      "produced 8.8 years ago; limit is 5",
      "no authenticity statement",
      "not linked to any criterion",
      "work for an employer or client needs a referee with contact details",
      "production date is invalid or in the future",
    ],
  );
  assert.deepEqual(r.criteriaCovered, ["c1", "c2", "c3"]);
});

test("POE-RPL-007: prior evidence covers a criterion only while current; certificate-only coverage still needs a practical check", () => {
  const m = (evidenceId: string, criterionId: string, evidenceDate: string, kind: string) => ({
    evidenceId,
    criterionId,
    evidenceDate,
    kind,
  });
  const r = call(
    "POE-RPL-007",
    {
      criterionIds: ["c1", "c2", "c3", "c4"],
      asOf: "2026-10-22",
      maxAgeYears: 5,
      mappings: [
        m("e1", "c1", "2025-06-01", "work_sample"),
        m("e2", "c2", "2025-01-01", "certificate"),
        m("e3", "c3", "2015-01-01", "work_sample"),
      ],
    },
    rpl,
  );
  assert.deepEqual(
    r.perCriterion.map((p: any) => [p.criterionId, p.status, p.needsChallengeOrInterview, p.stale]),
    [
      ["c1", "covered", false, []],
      ["c2", "covered", true, []],
      ["c3", "stale_only", false, ["e3"]],
      ["c4", "uncovered", false, []],
    ],
  );
  assert.equal(r.coveredPct, 50);
});

test("POE-RPL-009: RPL interview needs an independent assessor, adequate duration, consent for recording and criterion-level answers", () => {
  const iv = (o: any = {}) => ({
    learnerId: "L1",
    assessorId: "R1",
    startedAt: "2026-10-20T09:00:00Z",
    endedAt: "2026-10-20T09:45:00Z",
    recordingConsent: true,
    recordingSha256: H("a"),
    questions: [
      { criterionId: "c1", asked: true, satisfactory: true },
      { criterionId: "c1", asked: true, satisfactory: true },
      { criterionId: "c2", asked: true, satisfactory: false },
    ],
    ...o,
  });
  const r = call(
    "POE-RPL-009",
    { interview: iv(), criterionIds: ["c1", "c2", "c3"], minDurationMin: 30 },
    rpl,
  );
  assert.deepEqual(
    [r.valid, r.durationMin, r.criteriaSatisfied, r.criteriaOpen, r.recommendation],
    [true, 45, ["c1"], ["c2", "c3"], "further_evidence_needed"],
  );
  assert.equal(
    call(
      "POE-RPL-009",
      {
        interview: iv({ questions: [{ criterionId: "c1", asked: true, satisfactory: true }] }),
        criterionIds: ["c1"],
        minDurationMin: 30,
      },
      rpl,
    ).recommendation,
    "sufficient_to_support_credit",
  );
  const bad = call(
    "POE-RPL-009",
    {
      interview: iv({
        learnerId: "R1",
        endedAt: "2026-10-20T09:10:00Z",
        recordingConsent: false,
        interpreterNeeded: true,
      }),
      criterionIds: ["c1"],
      minDurationMin: 30,
      priorTrainerIds: ["R1"],
    },
    rpl,
  );
  assert.deepEqual(
    [bad.valid, bad.problems.length, bad.recommendation],
    [false, 5, "further_evidence_needed"],
  );
  throws(
    () =>
      call(
        "POE-RPL-009",
        { interview: iv({ assessorId: "R2" }), criterionIds: [], minDurationMin: 30 },
        rpl,
      ),
    /who conducted it/,
  );
});

test("POE-RPL-012: RPL recommendations categorise every unit, name gaps and a plan for partial credit, and are never the decision", () => {
  const rec = (o: any = {}) => ({
    learnerId: "L1",
    unitsRecommendedForCredit: ["u1"],
    unitsPartial: [{ unitId: "u2", gapCriterionIds: ["c1"] }],
    unitsNotSupported: ["u3", "u4"],
    rationale: "Work samples and interview support units one and two; gaps remain.",
    trainingPlan: "Short workshop on unit two gaps then supplementary task",
    ...o,
  });
  const all = ["u1", "u2", "u3", "u4"];
  assert.deepEqual(call("POE-RPL-012", { recommendation: rec(), allUnitIds: all }, rpl), {
    valid: true,
    problems: [],
    summary: { full: 1, partial: 1, none: 2 },
    isDecision: false,
    requiresDecisionBy: "rpl_panel_or_authorised_officer",
  });
  const bad = call(
    "POE-RPL-012",
    {
      recommendation: rec({
        unitsPartial: [{ unitId: "u2", gapCriterionIds: [] }],
        unitsNotSupported: ["u1", "u9"],
        trainingPlan: undefined,
        rationale: "short",
      }),
      allUnitIds: all,
    },
    rpl,
  );
  assert.equal(bad.problems.length, 7);
  throws(
    () =>
      call("POE-RPL-012", { recommendation: rec(), allUnitIds: all }, actor("L1", "rpl_assessor")),
    /about themselves/,
  );
});

test("POE-RPL-014: supplementary assessment is planned only for gap criteria, once each, dated after the decision and within attempt limits", () => {
  const p = (criterionId: string, method: string, dueOn: string, attemptNo = 1) => ({
    criterionId,
    method,
    dueOn,
    attemptNo,
  });
  const base = {
    gapCriterionIds: ["c1", "c2"],
    decisionDate: "2026-10-22",
    maxAttempts: 2,
    maxDaysFromDecision: 60,
  };
  assert.deepEqual(
    call(
      "POE-RPL-014",
      {
        ...base,
        plan: [p("c1", "practical_task", "2026-11-10"), p("c2", "oral_questions", "2026-11-20")],
      },
      rpl,
    ),
    {
      valid: true,
      problems: [],
      byMethod: { practical_task: 1, oral_questions: 1 },
      earliestDue: "2026-11-10",
      latestDue: "2026-11-20",
      attemptsExhausted: [],
    },
  );
  const bad = call(
    "POE-RPL-014",
    {
      ...base,
      plan: [
        p("c1", "practical_task", "2026-10-01"),
        p("c1", "written_task", "2027-03-01", 3),
        p("c9", "oral_questions", "2026-11-01"),
      ],
    },
    rpl,
  );
  assert.deepEqual(
    [bad.valid, bad.problems.length, bad.attemptsExhausted, bad.earliestDue, bad.latestDue],
    [false, 6, ["c1"], "2026-10-01", "2027-03-01"],
  );
});
