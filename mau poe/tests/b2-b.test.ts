import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, ev, throws } from "./helpers";
const stu = actor("L1", "student");
const tr = actor("T1", "trainer");
const asr = actor("A1", "internal_assessor");
const sup = actor("S1", "attachment_supervisor");
const ver = actor("V1", "internal_verifier");
test("POE-EVID-009: demonstrations need approved environment, safety briefing and observer for hazards", () => {
  const b = {
    environment: { id: "W1", approved: true, approvalRef: "AP1" },
    performedOn: "2026-09-01",
    durationMin: 90,
    criterionIds: ["C1"],
    equipment: ["lathe"],
    safetyBriefed: true,
  };
  assert.equal(call("POE-EVID-009", b, tr).valid, true);
  assert.equal(
    call(
      "POE-EVID-009",
      {
        ...b,
        environment: { id: "W", approved: true },
        safetyBriefed: false,
        equipment: [],
        hazardousTask: true,
      },
      tr,
    ).problems.length,
    4,
  );
});
test("POE-EVID-010: trainer observations are supporting only and must be timely", () => {
  const b = {
    trainerId: "T1",
    trainerUnits: ["U1"],
    unitId: "U1",
    observedOn: "2026-09-01",
    recordedOn: "2026-09-03",
    criterionIds: ["C1"],
    notes: "x".repeat(50),
  };
  const ok = call("POE-EVID-010", b, tr);
  assert.equal(ok.valid, true);
  assert.equal(ok.evidenceWeight, "supporting");
  const bad = call(
    "POE-EVID-010",
    { ...b, recordedOn: "2026-09-20", claimsCompetence: true, trainerUnits: [] },
    tr,
  );
  assert.equal(bad.problems.length, 3);
  assert.equal(call("POE-EVID-010", b, actor("T2", "trainer")).valid, false);
});
test("POE-EVID-011: assessor observation outcomes and recommendation", () => {
  const b = {
    assessorId: "A1",
    learnerId: "L1",
    authorisedForUnit: true,
    declaration: true,
    criteria: [
      { criterionId: "a", observed: true, outcome: "met" },
      { criterionId: "b", observed: true, outcome: "met" },
    ],
  };
  assert.equal(call("POE-EVID-011", b, asr).recommendation, "all_met");
  assert.equal(
    call(
      "POE-EVID-011",
      {
        ...b,
        criteria: [
          ...b.criteria,
          {
            criterionId: "c",
            observed: true,
            outcome: "not_met",
            note: "Did not isolate supply before work",
          },
        ],
      },
      asr,
    ).recommendation,
    "some_not_met",
  );
  assert.equal(
    call(
      "POE-EVID-011",
      { ...b, criteria: [{ criterionId: "a", observed: false }, b.criteria[0]] },
      asr,
    ).recommendation,
    "incomplete",
  );
  assert.equal(
    call("POE-EVID-011", { ...b, authorisedForUnit: false, declaration: false }, asr).valid,
    false,
  );
  assert.equal(
    call(
      "POE-EVID-011",
      { ...b, criteria: [{ criterionId: "x", observed: true, outcome: "not_met" }] },
      asr,
    ).valid,
    false,
  );
});
test("POE-EVID-012: supervisors report observations but never rate competence", () => {
  const b = {
    supervisor: { id: "S1", authorisedFrom: "2026-01-01", employerId: "E1" },
    employerId: "E1",
    observedOn: "2026-09-01",
    tasks: ["filing"],
    hours: 6,
    comment: "Learner assembled the unit independently and safely.",
  };
  assert.equal(call("POE-EVID-012", b, sup).valid, true);
  assert.equal(
    call("POE-EVID-012", { ...b, ratesCompetence: true, hours: 20, employerId: "E2" }, sup).problems
      .length,
    3,
  );
  assert.equal(call("POE-EVID-012", { ...b, observedOn: "2025-01-01" }, sup).valid, false);
});
test("POE-EVID-013: testimonials: relationship, contact verification, length, declaration", () => {
  const b = {
    author: {
      name: "Jane Customer",
      relationship: "customer",
      contact: "jane@x.co",
      contactVerified: true,
    },
    statement: Array(45).fill("word").join(" "),
    writtenOn: "2026-09-01",
    declarationOfTruth: true,
    tasksDescribed: ["service"],
  };
  assert.equal(call("POE-EVID-013", b, stu).valid, true);
  assert.ok(
    call(
      "POE-EVID-013",
      {
        ...b,
        author: {
          ...b.author,
          isFamilyMember: true,
          contactVerified: false,
          relationship: "friend",
        },
        statement: "too short",
        declarationOfTruth: false,
      },
      stu,
    ).problems.length >= 5,
  );
});
test("POE-EVID-016: critical checklist items must be met and cannot be N/A", () => {
  const i = (id: string, critical: boolean, response: string, comment?: string) => ({
    id,
    critical,
    response,
    comment,
  });
  assert.equal(
    call(
      "POE-EVID-016",
      { items: [i("a", true, "yes"), i("b", false, "yes"), i("c", false, "na")] },
      tr,
    ).recommendation,
    "met",
  );
  const f = call(
    "POE-EVID-016",
    { items: [i("a", true, "no", "skipped lockout"), i("b", false, "yes")] },
    tr,
  );
  assert.deepEqual([f.recommendation, f.criticalFailed], ["not_met", ["a"]]);
  assert.equal(
    call("POE-EVID-016", { items: [i("a", true, "na")] }, tr).recommendation,
    "incomplete",
  );
  assert.equal(
    call("POE-EVID-016", { items: [i("a", false, "no")] }, tr).recommendation,
    "incomplete",
  );
  assert.equal(
    call(
      "POE-EVID-016",
      {
        items: [i("a", true, "yes"), i("b", false, "no", "x"), i("c", false, "yes")],
        minNonCriticalPct: 80,
      },
      tr,
    ).recommendation,
    "not_met",
  );
});
test("POE-EVID-017: product checklist applies tolerances and flags critical failures", () => {
  const r = call(
    "POE-EVID-017",
    {
      items: [
        {
          id: "len",
          label: "Length",
          nominal: 100,
          tolerance: 0.5,
          unit: "mm",
          measured: 100.4,
          critical: true,
        },
        { id: "bore", label: "Bore", nominal: 20, tolerance: 0.1, measured: 20.3, critical: true },
        { id: "fin", label: "Finish", visualOk: true },
      ],
    },
    tr,
  );
  assert.deepEqual(
    r.results.map((x: any) => x.pass),
    [true, false, true],
  );
  assert.equal(r.overall, "fail");
  assert.deepEqual(r.criticalFailures, ["bore"]);
  assert.equal(
    call("POE-EVID-017", { items: [{ id: "a", label: "x", nominal: 1 }] }, tr).overall,
    "incomplete",
  );
  assert.equal(
    call("POE-EVID-017", { items: [{ id: "a", label: "x", visualOk: true }] }, tr).overall,
    "pass",
  );
});
test("POE-EVID-023: scanned signed documents", () => {
  const b = {
    scan: { pages: 2, dpi: 300, mime: "application/pdf", legible: true },
    requiredSignatories: ["learner", "supervisor"],
    attested: [
      { role: "learner", signed: true, dateOnDocument: "2026-09-02" },
      { role: "supervisor", signed: true },
    ],
    documentDate: "2026-09-01",
    scannedOn: "2026-09-05",
  };
  assert.equal(call("POE-EVID-023", b, stu).valid, true);
  const r = call(
    "POE-EVID-023",
    {
      ...b,
      scan: { ...b.scan, dpi: 100 },
      attested: [{ role: "learner", signed: true, dateOnDocument: "2026-08-01" }],
    },
    stu,
  );
  assert.deepEqual(r.missingSignatories, ["supervisor"]);
  assert.ok(r.problems.length >= 3);
});
test("POE-EVID-026: titles and descriptions must be meaningful", () => {
  assert.equal(
    call("POE-EVID-026", {
      title: "Lathe turning job card",
      description:
        "Job card showing the shaft turning sequence completed in workshop two for unit MECH 3.",
    }).ok,
    true,
  );
  const r = call("POE-EVID-026", { title: "IMG_1234.jpg", description: "photo" });
  assert.equal(r.problems.length, 2);
  assert.equal(
    call("POE-EVID-026", { title: "document", description: "a b c d e f g h i j k l m" }).ok,
    false,
  );
});
test("POE-EVID-028: collection date rules", () => {
  assert.equal(
    call("POE-EVID-028", {
      collectedOn: "2026-09-01",
      uploadedOn: "2026-09-02",
      workplace: { start: "2026-08-01", end: "2026-10-01" },
    }).valid,
    true,
  );
  assert.equal(
    call("POE-EVID-028", { collectedOn: "2026-09-05", uploadedOn: "2026-09-02" }).valid,
    false,
  );
  assert.equal(
    call("POE-EVID-028", {
      collectedOn: "2026-07-01",
      uploadedOn: "2026-09-02",
      workplace: { start: "2026-08-01", end: "2026-10-01" },
    }).valid,
    false,
  );
  assert.equal(call("POE-EVID-028", { collectedOn: "nope", uploadedOn: "x" }).valid, false);
  assert.equal(
    call("POE-EVID-028", {
      collectedOn: "2026-01-01",
      uploadedOn: "2026-09-02",
      window: { from: "2026-02-01", label: "unit" },
    }).valid,
    false,
  );
});
test("POE-EVID-029: context fields required per evidence kind", () => {
  assert.equal(
    call("POE-EVID-029", {
      kind: "workplace",
      context: {
        activity: "Rewiring a main distribution board today",
        employer: "E",
        supervisor: "S",
        task: "T",
      },
    }).valid,
    true,
  );
  assert.deepEqual(
    call("POE-EVID-029", {
      kind: "simulation",
      context: { activity: "Ledger posting task", scenario: "x", role: "accountant" },
    }).missing,
    ["platformActivityId"],
  );
  assert.deepEqual(
    call("POE-EVID-029", {
      kind: "project",
      context: {
        activity: "short",
        brief: "a brief of many words here ok",
        role: "lead",
        outcome: "done and dusted well enough",
      },
    }).thin,
    ["activity"],
  );
  assert.equal(call("POE-EVID-029", { kind: "zzz", context: {} }).valid, false);
});
test("POE-EVID-031: provenance by source type", () => {
  assert.equal(
    call("POE-EVID-031", { source: "learner", creator: { id: "L1" }, uploadedBy: "L1" }).valid,
    true,
  );
  assert.equal(
    call("POE-EVID-031", { source: "third_party", creator: { name: "X" }, uploadedBy: "L1" }).valid,
    false,
  );
  assert.equal(
    call("POE-EVID-031", { source: "vbl", creator: { id: "L1" }, uploadedBy: "system" }).valid,
    false,
  );
  assert.equal(
    call("POE-EVID-031", { source: "system", creator: { id: "sys" }, uploadedBy: "L1" }).valid,
    false,
  );
  assert.equal(
    call("POE-EVID-031", { source: "trainer", creator: { id: "T1" }, uploadedBy: "L1" }).provenance
      .assertedByUploader,
    false,
  );
});
test("POE-EVID-032: collection method must fit the evidence kind", () => {
  assert.equal(
    call("POE-EVID-032", { kind: "observation", method: "direct_observation" }).valid,
    true,
  );
  const r = call("POE-EVID-032", { kind: "observation", method: "upload" });
  assert.equal(r.valid, false);
  assert.ok(r.allowed.includes("video_recording"));
  assert.equal(call("POE-EVID-032", { kind: "hologram", method: "x" }).valid, false);
});
test("POE-EVID-034: annotations are threaded and filtered by viewer role", () => {
  const a = (id: string, authorId: string, visibility: string, parentId?: string, at = id) => ({
    id,
    parentId,
    authorId,
    authorRole: "x",
    visibility,
    text: id,
    at,
  });
  const list = [
    a("1", "A1", "all"),
    a("2", "L1", "all", "1"),
    a("3", "V1", "verifier_only", "1"),
    a("4", "A1", "staff", "3"),
    a("5", "A1", "staff"),
  ];
  assert.deepEqual(
    call("POE-EVID-034", { annotations: list, viewerRole: "student", viewerId: "L1" }).map(
      (x: any) => x.id,
    ),
    ["1", "2"],
  );
  assert.deepEqual(
    call("POE-EVID-034", {
      annotations: list,
      viewerRole: "internal_assessor",
      viewerId: "A1",
    }).map((x: any) => [x.id, x.depth]),
    [
      ["1", 0],
      ["2", 1],
      ["5", 0],
    ],
  );
  assert.equal(
    call("POE-EVID-034", { annotations: list, viewerRole: "internal_verifier", viewerId: "V1" })
      .length,
    5,
  );
});
test("POE-EVID-049: download rules by status, ownership and confidentiality", () => {
  const e = { learnerId: "L1", status: "submitted" };
  assert.equal(call("POE-EVID-049", { evidence: e, action: "download" }, stu).allowed, true);
  assert.equal(
    call("POE-EVID-049", { evidence: e, action: "download" }, actor("L2", "student")).allowed,
    false,
  );
  assert.equal(
    call("POE-EVID-049", { evidence: { ...e, status: "draft" }, action: "download" }, asr).allowed,
    false,
  );
  const c = { ...e, confidential: true, redactedVersionAvailable: true };
  assert.equal(call("POE-EVID-049", { evidence: c, action: "download" }, asr).allowed, false);
  const r = call(
    "POE-EVID-049",
    { evidence: c, action: "download", purpose: "Moderation sample review" },
    asr,
  );
  assert.equal(r.variant, "redacted");
  assert.equal(
    call("POE-EVID-049", { evidence: c, action: "download", purpose: "Moderation review" }, ver)
      .variant,
    "original",
  );
  assert.equal(
    call("POE-EVID-049", { evidence: c, action: "download", purpose: "x" }, tr).allowed,
    false,
  );
});
const j = (p: boolean, r = "because it is fine") => ({ pass: p, reasoning: r });
test("POE-QUAL-005: reasoning must support the overall decision", () => {
  const all = { validity: j(true), sufficiency: j(true), authenticity: j(true), currency: j(true) };
  assert.equal(
    call("POE-QUAL-005", { evidenceId: "E", judgements: all, overall: "accept" }, asr).consistent,
    true,
  );
  assert.equal(
    call("POE-QUAL-005", { evidenceId: "E", judgements: all, overall: "reject" }, asr).consistent,
    false,
  );
  const f = { ...all, currency: j(false, "old") };
  const r = call("POE-QUAL-005", { evidenceId: "E", judgements: f, overall: "accept" }, asr);
  assert.equal(r.problems.length, 2);
  assert.equal(
    call(
      "POE-QUAL-005",
      {
        evidenceId: "E",
        judgements: { ...f, currency: j(false, "Photo dated two years before the unit started") },
        overall: "return",
      },
      asr,
    ).consistent,
    true,
  );
});
test("POE-QUAL-006: weighted checklist with mandatory items", () => {
  const cl = [
    { id: "a", label: "a", mandatory: true, weight: 5 },
    { id: "b", label: "b", mandatory: false, weight: 5 },
  ];
  assert.equal(
    call("POE-QUAL-006", { checklist: cl, answers: { a: true, b: true }, passMarkPct: 80 }, asr)
      .passed,
    true,
  );
  const r = call(
    "POE-QUAL-006",
    { checklist: cl, answers: { a: false, b: true }, passMarkPct: 40 },
    asr,
  );
  assert.deepEqual([r.passed, r.failedMandatory, r.scorePct], [false, ["a"], 50]);
  assert.deepEqual(
    call("POE-QUAL-006", { checklist: cl, answers: { a: true }, passMarkPct: 10 }, asr).unanswered,
    ["b"],
  );
});
test("POE-QUAL-007: authenticity verification record and independence", () => {
  const b = {
    evidenceId: "E",
    uploaderId: "L1",
    methods: ["learner_interview", "original_sighted"],
    outcome: "verified",
    notes: "Learner explained each step and showed original.",
  };
  assert.equal(call("POE-QUAL-007", b, asr).record.strength, "strong");
  assert.equal(
    call("POE-QUAL-007", { ...b, methods: ["hash_match"] }, asr).record.strength,
    "weak",
  );
  throws(() => call("POE-QUAL-007", { ...b, uploaderId: "A1" }, asr), /own evidence/);
  throws(() => call("POE-QUAL-007", { ...b, methods: ["telepathy"] }, asr));
});
test("POE-QUAL-008: identity confirmation masks documents and applies stakes", () => {
  const r = call(
    "POE-QUAL-008",
    {
      learnerId: "L1",
      checks: [{ method: "national_id_sighted", documentNo: "12345678" }],
      highStakes: false,
    },
    asr,
  );
  assert.equal(r.sufficient, true);
  assert.equal(r.record.maskedDocuments[0], "****5678");
  assert.equal(
    call(
      "POE-QUAL-008",
      {
        learnerId: "L1",
        checks: [{ method: "national_id_sighted", documentNo: "12345678" }],
        highStakes: true,
      },
      asr,
    ).sufficient,
    false,
  );
  assert.equal(
    call(
      "POE-QUAL-008",
      {
        learnerId: "L1",
        checks: [
          { method: "national_id_sighted", documentNo: "12345678" },
          { method: "host_biometric" },
        ],
        highStakes: true,
      },
      asr,
    ).sufficient,
    true,
  );
  throws(
    () =>
      call(
        "POE-QUAL-008",
        { learnerId: "L1", checks: [{ method: "student_card_sighted" }], highStakes: false },
        asr,
      ),
    /document number/,
  );
});
test("POE-QUAL-015: supervisor confirmation validity", () => {
  const b = {
    supervisor: { id: "S1", authorisedFrom: "2026-01-01" },
    placement: { start: "2026-03-01", end: "2026-06-01" },
    confirmation: {
      confirmedOn: "2026-04-01",
      tasks: ["t"],
      hoursSupervised: 20,
      statement: Array(30).fill("w").join(" "),
      learnerPresentAndPerformed: true,
    },
  };
  assert.equal(call("POE-QUAL-015", b, sup).accepted, true);
  assert.equal(
    call(
      "POE-QUAL-015",
      {
        ...b,
        confirmation: {
          ...b.confirmation,
          learnerPresentAndPerformed: false,
          confirmedOn: "2026-02-01",
        },
      },
      sup,
    ).problems.length,
    2,
  );
  assert.equal(call("POE-QUAL-015", b, actor("S2", "attachment_supervisor")).accepted, false);
});
test("POE-QUAL-016: questioning confirms understanding by rated answers", () => {
  const q = (id: string, rating: string, c = "C1") => ({
    id,
    criterionId: c,
    modelAnswerPoints: ["p1", "p2"],
    pointsCovered: 2,
    rating,
  });
  const ok = call(
    "POE-QUAL-016",
    {
      questions: [
        q("1", "satisfactory"),
        q("2", "satisfactory"),
        q("3", "satisfactory"),
        q("4", "partial", "C2"),
      ],
    },
    asr,
  );
  assert.deepEqual(
    [ok.satisfactoryPct, ok.understandingConfirmed, ok.weakCriteria],
    [75, true, ["C2"]],
  );
  assert.equal(
    call("POE-QUAL-016", { questions: [q("1", "satisfactory")] }, asr).understandingConfirmed,
    false,
  );
  assert.equal(
    call(
      "POE-QUAL-016",
      {
        questions: [
          { ...q("1", "satisfactory"), pointsCovered: 5 },
          q("2", "satisfactory"),
          q("3", "satisfactory"),
        ],
      },
      asr,
    ).problems.length,
    1,
  );
});
test("POE-QUAL-017: follow-up demonstration notice and request limits", () => {
  const b = {
    evidenceId: "E",
    criterionIds: ["C1"],
    reason: "Photos do not show the weld being performed.",
    requestedOn: "2026-10-23T08:00:00Z",
    priorRequests: 0,
  };
  const r = call("POE-QUAL-017", b, asr);
  assert.equal(r.request.dueOn.slice(0, 10), "2026-10-28");
  throws(() => call("POE-QUAL-017", { ...b, dueOn: "2026-10-24T00:00:00Z" }, asr), /notice/);
  throws(() => call("POE-QUAL-017", { ...b, priorRequests: 2 }, asr), /maximum/);
  throws(() => call("POE-QUAL-017", { ...b, criterionIds: [] }, asr));
});
test("POE-QUAL-018: authenticity concern is an inquiry with logged steps", () => {
  const c0 = { id: "C", status: "raised", log: [] };
  const c1 = call(
    "POE-QUAL-018",
    { concern: c0, to: "under_inquiry", note: "Asked learner to explain procedure" },
    asr,
  );
  throws(
    () =>
      call(
        "POE-QUAL-018",
        {
          concern: c0,
          to: "resolved",
          resolution: "clarified_no_issue",
          note: "skip inquiry step",
        },
        asr,
      ),
    /cannot move/,
  );
  throws(
    () =>
      call(
        "POE-QUAL-018",
        { concern: c1, to: "resolved", note: "resolved without resolution" },
        asr,
      ),
    /resolution/,
  );
  const c2 = call(
    "POE-QUAL-018",
    {
      concern: c1,
      to: "resolved",
      resolution: "clarified_no_issue",
      note: "Learner demonstrated skills in person",
    },
    asr,
  );
  assert.equal(c2.log.length, 2);
  throws(() =>
    call(
      "POE-QUAL-018",
      {
        concern: c1,
        to: "referred",
        resolution: "clarified_no_issue",
        note: "wrong resolution for referral",
      },
      asr,
    ),
  );
});
test("POE-QUAL-021: remediation tasks: lifecycle, ownership and overdue", () => {
  const t = (id: string, due: string, status = "open", a = "L1") => ({
    id,
    title: "t",
    dueOn: due,
    status,
    assigneeId: a,
  });
  const base = [t("1", "2026-10-01"), t("2", "2026-12-01")];
  const r = call("POE-QUAL-021", { tasks: base, asOf: "2026-10-22" }, asr);
  assert.deepEqual([r.overdue, r.openCount], [["1"], 2]);
  const d = call(
    "POE-QUAL-021",
    { tasks: base, update: { id: "1", to: "done" }, asOf: "2026-10-22" },
    stu,
  );
  assert.equal(d.tasks[0].completedOn, "2026-10-22");
  assert.deepEqual(d.overdue, []);
  throws(
    () =>
      call("POE-QUAL-021", { tasks: base, update: { id: "1", to: "done" } }, actor("X", "trainer")),
    /assignee/,
  );
  throws(
    () =>
      call(
        "POE-QUAL-021",
        { tasks: [t("1", "2026-10-01", "done")], update: { id: "1", to: "open" } },
        stu,
      ),
    /cannot move/,
  );
});
test("POE-QUAL-027: acceptance criteria per assessment body", () => {
  const rules = {
    bodyId: "B",
    allowedKinds: ["document", "observation"],
    maxAgeDays: 365,
    requireIndividualOrStatement: true,
    allowSimulated: false,
  };
  const r = call(
    "POE-QUAL-027",
    {
      rules,
      asOf: "2026-10-22",
      evidence: [
        ev(),
        ev({ id: "E2", kind: "video" }),
        ev({ id: "E3", collectedAt: "2024-01-01" }),
        ev({ id: "E4", individual: false }),
        ev({ id: "E5", source: "vbl" }),
      ],
    },
    asr,
  );
  assert.deepEqual(
    r.map((x: any) => x.acceptable),
    [true, false, false, false, false],
  );
});
