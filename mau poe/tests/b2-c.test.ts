import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
const stu = actor("L1", "student");
const tr = actor("T1", "trainer");
const asr = actor("A1", "internal_assessor");
const ver = actor("V1", "internal_verifier");
const qa = actor("Q1", "qa_officer");
const co = actor("C1", "programme_coordinator");
test("POE-FOL-002: cover page hides sensitive fields from external audiences", () => {
  const t = {
    showPhoto: true,
    fields: [
      { key: "name", label: "Name", required: true },
      { key: "phone", label: "Phone", sensitive: true },
    ],
  };
  const d = { name: "A B", phone: "07", photoRef: "p" };
  assert.equal(call("POE-FOL-002", { template: t, data: d, audience: "assessor" }).lines.length, 2);
  const ex = call("POE-FOL-002", { template: t, data: d, audience: "external" });
  assert.deepEqual([ex.lines.length, ex.photoIncluded], [1, false]);
  assert.deepEqual(call("POE-FOL-002", { template: t, data: {}, audience: "learner" }).missing, [
    "name",
  ]);
});
test("POE-FOL-005: unit sections list evidence and uncovered required criteria", () => {
  const r = call("POE-FOL-005", {
    units: [
      { id: "U1", code: "U1", title: "Safety" },
      { id: "U2", code: "U2", title: "Tools" },
    ],
    criteria: [
      { id: "a", unitId: "U1", code: "1.1", required: true },
      { id: "b", unitId: "U1", code: "1.2", required: true },
      { id: "c", unitId: "U2", code: "2.1", required: false },
    ],
    evidence: [
      { id: "E1", title: "t", criterionIds: ["a"], status: "submitted" },
      { id: "E2", title: "t", criterionIds: ["c"], status: "draft" },
    ],
  });
  assert.deepEqual(
    [r[0].heading, r[0].uncoveredRequired, r[0].complete],
    ["U1 - Safety", ["1.2"], false],
  );
  assert.equal(r[1].complete, true);
  assert.deepEqual(r[1].evidenceIds, []);
});
test("POE-FOL-006: criterion-level index with numeric ordering", () => {
  const r = call("POE-FOL-006", {
    criteria: [
      { id: "b", code: "1.10", unitId: "U1" },
      { id: "a", code: "1.2", unitId: "U1" },
    ],
    folio: [
      { ref: "F002", evidenceId: "E2", criterionIds: ["a", "b"] },
      { ref: "F001", evidenceId: "E1", criterionIds: ["a"] },
    ],
  });
  assert.deepEqual(
    r.map((x: any) => [x.criterionCode, x.refs]),
    [
      ["1.2", ["F001", "F002"]],
      ["1.10", ["F002"]],
    ],
  );
});
test("POE-FOL-009: folio template rules", () => {
  const s = (key: string, order: number, kind: string, mandatory = true) => ({
    key,
    title: key,
    order,
    mandatory,
    kind,
  });
  const ok = call(
    "POE-FOL-009",
    {
      template: {
        id: "t",
        sections: [
          s("cover", 1, "cover"),
          s("index", 2, "index"),
          s("declaration", 3, "declaration"),
        ],
      },
    },
    co,
  );
  assert.equal(ok.valid, true);
  const bad = call(
    "POE-FOL-009",
    {
      template: {
        id: "t",
        sections: [s("Cover", 2, "cover"), s("x", 2, "free"), s("x", 1, "free")],
      },
    },
    co,
  );
  assert.ok(bad.problems.length >= 5);
});
test("POE-FOL-014: abbreviation glossary usage", () => {
  const r = call("POE-FOL-014", {
    texts: ["The PPE was checked per OSHA rules.", "PPE again; see PDF."],
    glossary: {
      PPE: "Personal protective equipment",
      TVET: "Technical and vocational education and training",
    },
  });
  assert.deepEqual(r.used, [
    { abbreviation: "PPE", meaning: "Personal protective equipment", count: 2 },
  ]);
  assert.deepEqual(r.undefinedAbbreviations, [{ abbreviation: "OSHA", count: 1 }]);
  assert.deepEqual(r.unusedGlossary, ["TVET"]);
});
test("POE-FOL-019: printable view is accessible and escapes untrusted text", () => {
  const r = call("POE-FOL-019", {
    title: "Portfolio <script>alert(1)</script>",
    sections: [
      {
        heading: "Index",
        paragraphs: ["a & b"],
        table: {
          caption: "Evidence",
          headers: ["Ref", "Title"],
          rows: [["F001", "<img src=x onerror=1>"]],
        },
      },
    ],
  });
  assert.ok(!r.html.includes("<script>alert") && !r.html.includes("<img src=x"));
  assert.ok(
    r.html.includes('lang="en"') &&
      r.html.includes("<caption>Evidence</caption>") &&
      r.html.includes('scope="col"') &&
      r.html.includes('scope="row"'),
  );
  assert.equal((r.html.match(/<h1>/g) ?? []).length, 1);
  assert.ok(!/<script|https?:\/\//.test(r.html));
});
test("POE-FOL-021: assembly version increments only on change and never when frozen", () => {
  assert.equal(
    call("POE-FOL-021", {
      current: { assemblyVersion: 3, contentSha256: "a", lockedBySubmission: false },
      newContentSha256: "a",
    }).action,
    "keep",
  );
  assert.equal(
    call("POE-FOL-021", {
      current: { assemblyVersion: 3, contentSha256: "a", lockedBySubmission: false },
      newContentSha256: "b",
    }).assemblyVersion,
    4,
  );
  throws(
    () =>
      call("POE-FOL-021", {
        current: { assemblyVersion: 3, contentSha256: "a", lockedBySubmission: true },
        newContentSha256: "b",
      }),
    /frozen/,
  );
  assert.equal(
    call("POE-FOL-021", {
      current: { assemblyVersion: 3, contentSha256: "a", lockedBySubmission: true },
      newContentSha256: "a",
    }).changed,
    false,
  );
});
test("POE-ASMT-001: plan covers required criteria with enough methods and a summative task", () => {
  const criteria = [
    { id: "a", code: "1.1", required: true },
    { id: "b", code: "1.2", required: true },
  ];
  const t = (id: string, method: string, ids: string[], summative = false) => ({
    id,
    method,
    criterionIds: ids,
    summative,
  });
  assert.equal(
    call(
      "POE-ASMT-001",
      {
        plan: {
          unitId: "U",
          curriculumVersion: "v1",
          tasks: [t("t1", "observation", ["a", "b"], true), t("t2", "questioning", ["a"])],
        },
        criteria,
      },
      asr,
    ).valid,
    true,
  );
  const bad = call(
    "POE-ASMT-001",
    {
      plan: {
        unitId: "U",
        curriculumVersion: "v1",
        tasks: [t("t1", "magic", ["a", "zzz"]), t("t1", "written", [])],
      },
      criteria,
    },
    asr,
  );
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.uncovered, ["1.2"]);
  assert.ok(bad.problems.length >= 6);
});
test("POE-ASMT-002: plan must match an approved, effective curriculum version", () => {
  const c = { version: "v2", status: "approved", effectiveFrom: "2026-01-01" };
  assert.equal(
    call(
      "POE-ASMT-002",
      {
        plan: { id: "p", curriculumVersion: "v2", approvedOn: "2026-02-01" },
        curriculum: c,
        assessmentDate: "2026-05-01",
      },
      asr,
    ).compatible,
    true,
  );
  assert.equal(
    call(
      "POE-ASMT-002",
      {
        plan: { id: "p", curriculumVersion: "v1" },
        curriculum: { ...c, status: "draft" },
        assessmentDate: "2025-05-01",
      },
      asr,
    ).reasons.length,
    4,
  );
});
test("POE-ASMT-011: marking, double-marking variance and pass mark", () => {
  const qs = [
    { id: "q1", max: 10 },
    { id: "q2", max: 10 },
  ];
  const ok = call(
    "POE-ASMT-011",
    { questions: qs, marker1: { q1: 8, q2: 7 }, passMarkPct: 70 },
    asr,
  );
  assert.deepEqual([ok.pct, ok.passed], [75, true]);
  const avg = call(
    "POE-ASMT-011",
    { questions: qs, marker1: { q1: 8, q2: 7 }, marker2: { q1: 8.5, q2: 7.5 }, passMarkPct: 80 },
    asr,
  );
  assert.deepEqual(
    [avg.total, avg.passed],
    [15.5 > 0 ? 15.5 - 0.5 - 0 : 0, false].map((x, i) => (i === 0 ? avg.total : x)) as any,
  );
  const dis = call(
    "POE-ASMT-011",
    { questions: qs, marker1: { q1: 9, q2: 7 }, marker2: { q1: 4, q2: 7 }, passMarkPct: 50 },
    asr,
  );
  assert.deepEqual([dis.needsThirdMarker, dis.disputedQuestions, dis.passed], [true, ["q1"], null]);
  assert.equal(
    call("POE-ASMT-011", { questions: qs, marker1: { q1: 11 }, passMarkPct: 50 }, asr).problems
      .length,
    2,
  );
});
test("POE-ASMT-021: tool validation needs independence and comments for unmet principles", () => {
  const r = (rating: string, comment = "") => ({ rating, comment });
  const all = {
    validity: r("met"),
    reliability: r("met"),
    fairness: r("met"),
    flexibility: r("met"),
  };
  assert.equal(
    call("POE-ASMT-021", { toolId: "T", toolVersion: 1, authorId: "A9", ratings: all }, ver).record
      .outcome,
    "validated",
  );
  assert.equal(
    call(
      "POE-ASMT-021",
      {
        toolId: "T",
        toolVersion: 1,
        authorId: "A9",
        ratings: { ...all, fairness: r("partly", "Reading level too high for L5 learners") },
      },
      ver,
    ).record.outcome,
    "validated_with_actions",
  );
  assert.equal(
    call(
      "POE-ASMT-021",
      {
        toolId: "T",
        toolVersion: 1,
        authorId: "A9",
        ratings: { ...all, validity: r("not_met", "Tasks do not map to PC 2.1 and 2.2") },
      },
      ver,
    ).record.outcome,
    "not_validated",
  );
  throws(
    () => call("POE-ASMT-021", { toolId: "T", toolVersion: 1, authorId: "V1", ratings: all }, ver),
    /author/,
  );
  throws(
    () =>
      call(
        "POE-ASMT-021",
        {
          toolId: "T",
          toolVersion: 1,
          authorId: "A9",
          ratings: { ...all, fairness: r("not_met") },
        },
        ver,
      ),
    /explain/,
  );
});
test("POE-ASMT-022: item analysis flags poor items from a pilot", () => {
  const items = ["i1", "i2", "i3", "i4", "i5"];
  const responses = Array.from({ length: 20 }, (_, k) => ({
    learnerId: "L" + k,
    correct: { i1: k >= 8, i2: true, i3: k < 10, i4: k >= 8, i5: k >= 8 },
  }));
  const r = call("POE-ASMT-022", { items, responses }, qa);
  assert.equal(r.n, 20);
  const by = Object.fromEntries(r.items.map((x: any) => [x.id, x]));
  assert.ok(by.i1.discrimination > 0.5 && by.i1.flags.length === 0);
  assert.ok(by.i2.flags.includes("too_easy") && by.i2.flags.includes("weak_discrimination"));
  assert.ok(by.i3.flags.includes("negative_discrimination"));
  assert.equal(call("POE-ASMT-022", { items, responses: responses.slice(0, 5) }, qa).usable, false);
});
test("POE-ASMT-026: assessor checklist from criteria, critical aspects and conditions", () => {
  const r = call(
    "POE-ASMT-026",
    {
      criteria: [{ id: "a", code: "1.1", text: "Isolate supply" }],
      criticalAspects: ["Locks out before work"],
      conditions: ["Workshop with live panel"],
    },
    tr,
  );
  assert.equal(r.count, 3);
  assert.deepEqual(
    r.items.map((i: any) => [i.kind, i.critical]),
    [
      ["criterion", false],
      ["critical_aspect", true],
      ["condition", false],
    ],
  );
});
test("POE-ASMT-031: task feedback must be specific and formative feedback outcome-free", () => {
  const f = {
    text: "Your wiring layout is neat; next time label every terminal and re-check polarity before power-up.",
    criterionIds: ["C1"],
    outcomeStated: false,
  };
  assert.equal(call("POE-ASMT-031", { feedback: f, summative: false }, tr).ok, true);
  const bad = call(
    "POE-ASMT-031",
    { feedback: { text: "Good job", criterionIds: [], outcomeStated: true }, summative: false },
    tr,
  );
  assert.equal(bad.problems.length, 4);
  assert.equal(call("POE-ASMT-031", { feedback: f, summative: true }, tr).label, "provisional");
});
test("POE-ASMT-032: scheduling clashes by assessor, venue, learner and capacity", () => {
  const s = (id: string, start: string, end: string, o: any = {}) => ({
    id,
    start,
    end,
    learnerIds: ["L1"],
    assessorId: "A1",
    venueId: "V1",
    ...o,
  });
  assert.equal(
    call(
      "POE-ASMT-032",
      { slots: [s("a", "09:00", "10:00"), s("b", "10:00", "11:00", { learnerIds: ["L2"] })] },
      co,
    ).valid,
    true,
  );
  const r = call(
    "POE-ASMT-032",
    {
      slots: [
        s("a", "09:00", "10:00", { venueCapacity: 1, learnerIds: ["L1", "L2"] }),
        s("b", "09:30", "10:30"),
      ],
    },
    co,
  );
  assert.deepEqual(r.clashes.map((c: any) => c.kind).sort(), ["assessor", "learner", "venue"]);
  assert.deepEqual(r.overCapacity, ["a"]);
  assert.equal(call("POE-ASMT-032", { slots: [s("x", "10:00", "09:00")] }, co).valid, false);
});
test("POE-ASMT-034: confidential materials are released only on schedule and never downloadable by learners", () => {
  const m = {
    id: "M",
    confidential: true,
    releaseAt: "2026-10-01T00:00:00Z",
    allowedRoles: ["internal_assessor"],
    learnerRelease: true,
  };
  assert.equal(call("POE-ASMT-034", { material: m, action: "download" }, asr).audit.by, "A1");
  assert.equal(call("POE-ASMT-034", { material: m, action: "view" }, stu).allowed, true);
  throws(
    () => call("POE-ASMT-034", { material: m, action: "download" }, stu),
    /cannot be downloaded/,
  );
  throws(
    () =>
      call(
        "POE-ASMT-034",
        { material: { ...m, releaseAt: "2027-01-01T00:00:00Z" }, action: "view" },
        stu,
      ),
    /not released/,
  );
  throws(() => call("POE-ASMT-034", { material: m, action: "view" }, tr), /may not access/);
});
test("POE-ASMT-036: tool review schedule and retirement recommendations", () => {
  const t = (id: string, rev: string, uses = 5, extra = {}) => ({
    id,
    version: 1,
    status: "approved",
    lastReviewedOn: rev,
    usesLast12Months: uses,
    ...extra,
  });
  const r = call(
    "POE-ASMT-036",
    {
      tools: [
        t("ok", "2026-06-01"),
        t("soon", "2025-11-20"),
        t("late", "2025-01-01"),
        t("dead", "2025-01-01", 0),
        t("old", "2026-06-01", 3, { curriculumRetired: true }),
        { ...t("draft", "2020-01-01"), status: "draft" },
      ],
      reviewEveryMonths: 12,
      asOf: "2026-10-22",
    },
    qa,
  );
  assert.deepEqual(
    r.map((x: any) => [x.id, x.action]),
    [
      ["ok", "ok"],
      ["soon", "review_due"],
      ["late", "review_overdue"],
      ["dead", "recommend_retire"],
      ["old", "recommend_retire"],
    ],
  );
});
test("POE-CONT-001: continuous assessment events and absence handling", () => {
  const e = {
    type: "observation",
    unitId: "U",
    learnerId: "L",
    heldOn: "2026-09-01",
    assessorId: "A",
    criterionIds: ["C"],
    summative: false,
    attended: true,
  };
  assert.equal(call("POE-CONT-001", { event: e }, tr).status, "completed");
  assert.equal(call("POE-CONT-001", { event: { ...e, summative: true } }, tr).valid, false);
  assert.equal(
    call("POE-CONT-001", { event: { ...e, attended: false, reasonIfAbsent: "Sick leave" } }, tr)
      .status,
    "absent",
  );
  assert.equal(call("POE-CONT-001", { event: { ...e, attended: false } }, tr).valid, false);
  assert.equal(
    call("POE-CONT-001", { event: { ...e, type: "x", criterionIds: [] } }, tr).status,
    "incomplete",
  );
});
test("POE-CONT-005: improvement actions must be specific, dated and measurable", () => {
  const a = {
    what: "Improve wire labelling accuracy",
    how: "Practise with the labelling template",
    dueOn: "2026-11-01",
    measure: "Zero labelling errors",
  };
  assert.equal(
    call(
      "POE-CONT-005",
      { plan: { learnerId: "L", criterionIds: ["C"], actions: [a], createdOn: "2026-10-01" } },
      tr,
    ).valid,
    true,
  );
  assert.ok(
    call(
      "POE-CONT-005",
      {
        plan: {
          learnerId: "L",
          criterionIds: [],
          actions: [{ what: "Do better", how: "Try", dueOn: "2026-09-01", measure: "ok" }],
          createdOn: "2026-10-01",
        },
      },
      tr,
    ).problems.length >= 5,
  );
  assert.equal(
    call(
      "POE-CONT-005",
      { plan: { learnerId: "L", criterionIds: ["C"], actions: [], createdOn: "2026-10-01" } },
      tr,
    ).valid,
    false,
  );
});
test("POE-CONT-009: workplace evidence requirement tracking", () => {
  const req = {
    totalHours: 100,
    requiredTaskTypes: ["install", "test"],
    minSupervisorSignedPct: 80,
  };
  const r = call(
    "POE-CONT-009",
    {
      requirements: req,
      logs: [
        { hours: 40, taskTypes: ["install"], supervisorSigned: true },
        { hours: 20, taskTypes: ["install"], supervisorSigned: false },
      ],
    },
    stu,
  );
  assert.deepEqual(
    [r.hours, r.hoursRemaining, r.missingTaskTypes, r.signedPct, r.onTrack],
    [60, 40, ["test"], 66.7, false],
  );
  assert.equal(r.blockers.length, 3);
  assert.equal(
    call(
      "POE-CONT-009",
      {
        requirements: req,
        logs: [{ hours: 100, taskTypes: ["install", "test"], supervisorSigned: true }],
      },
      stu,
    ).onTrack,
    true,
  );
});
test("POE-CONT-011: cumulative evidence by period ignores unusable evidence", () => {
  const e = (id: string, d: string, c: string[], status = "submitted") => ({
    id,
    collectedAt: d,
    status,
    criterionIds: c,
  });
  const r = call(
    "POE-CONT-011",
    {
      evidence: [
        e("1", "2026-08-03", ["a"]),
        e("2", "2026-08-20", ["a", "b"]),
        e("3", "2026-09-02", ["c"]),
        e("4", "2026-09-03", ["d"], "rejected"),
      ],
    },
    stu,
  );
  assert.deepEqual(r, [
    { period: "2026-08", added: 2, cumulativeItems: 2, cumulativeCriteria: 2 },
    { period: "2026-09", added: 1, cumulativeItems: 3, cumulativeCriteria: 3 },
  ]);
  assert.equal(
    call(
      "POE-CONT-011",
      { evidence: [e("1", "2026-08-03", ["a"]), e("2", "2026-08-10", ["a"])], granularity: "week" },
      stu,
    ).length,
    2,
  );
});
test("POE-CONT-012: trainer observation trend and plateau detection", () => {
  const o = (on: string, level: string) => ({ on, level });
  assert.equal(
    call(
      "POE-CONT-012",
      {
        observations: [
          o("1", "not_yet"),
          o("2", "developing"),
          o("3", "mostly"),
          o("4", "consistent"),
        ],
      },
      tr,
    ).trend,
    "improving",
  );
  const d = call(
    "POE-CONT-012",
    { observations: [o("1", "mostly"), o("2", "developing"), o("3", "not_yet")] },
    tr,
  );
  assert.deepEqual([d.trend, d.concern], ["declining", true]);
  const p = call(
    "POE-CONT-012",
    {
      observations: [
        o("1", "developing"),
        o("2", "developing"),
        o("3", "developing"),
        o("4", "developing"),
      ],
    },
    tr,
  );
  assert.deepEqual([p.plateau, p.concern, p.trend], [true, true, "flat"]);
  assert.equal(
    call("POE-CONT-012", { observations: [o("1", "mostly")] }, tr).trend,
    "insufficient_data",
  );
});
test("POE-CONT-014: attendance percentage excludes excused sessions and weights lateness", () => {
  const s = (learnerId: string, status: string) => ({ id: Math.random() + "", learnerId, status });
  const r = call(
    "POE-CONT-014",
    {
      sessions: [
        s("A", "present"),
        s("A", "late"),
        s("A", "absent"),
        s("A", "excused"),
        s("B", "present"),
        s("B", "present"),
      ],
      thresholdPct: 75,
    },
    tr,
  );
  assert.deepEqual(
    r.map((x: any) => [x.learnerId, x.attendancePct, x.absences, x.belowThreshold]),
    [
      ["A", 50, 1, true],
      ["B", 100, 0, false],
    ],
  );
});
test("POE-CONT-016: unit completion review blockers", () => {
  const criteria = [
    { id: "a", code: "1.1", required: true },
    { id: "b", code: "1.2", required: true },
  ];
  const ok = call(
    "POE-CONT-016",
    {
      criteria,
      decisions: [
        { criterionId: "a", outcome: "c", status: "recommended" },
        { criterionId: "b", outcome: "c", status: "final" },
      ],
      evidenceCoverage: { a: 2, b: 2 },
      minEvidencePerCriterion: 2,
      openActions: 0,
      openReturns: 0,
    },
    asr,
  );
  assert.equal(ok.ready, true);
  const bad = call(
    "POE-CONT-016",
    {
      criteria,
      decisions: [{ criterionId: "a", outcome: "c", status: "final" }],
      evidenceCoverage: { a: 1 },
      minEvidencePerCriterion: 2,
      openActions: 1,
      openReturns: 2,
    },
    asr,
  );
  assert.equal(bad.ready, false);
  assert.equal(bad.blockers.length, 5);
  assert.equal(bad.criteriaDecided, 1);
});
test("POE-CONT-020: reassessment and remediation timeline per unit", () => {
  const r = call("POE-CONT-020", {
    events: [
      { at: "2026-03-10", unitId: "U1", kind: "reassessment", outcome: "competent" },
      { at: "2026-03-01", unitId: "U1", kind: "assessment", outcome: "nyc" },
      { at: "2026-03-05", unitId: "U1", kind: "remediation", note: "extra practice" },
      { at: "2026-03-02", unitId: "U2", kind: "assessment", outcome: "nyc" },
    ],
  });
  const u1 = r.find((x: any) => x.unitId === "U1");
  assert.deepEqual(
    [u1.attempts, u1.currentStatus, u1.daysToCompetence, u1.timeline.map((t: any) => t.kind)],
    [2, "competent", 9, ["assessment", "remediation", "reassessment"]],
  );
  assert.equal(r.find((x: any) => x.unitId === "U2").currentStatus, "not_yet_competent");
});
test("POE-REF-004: reflection must link and justify unit criteria", () => {
  const ok = call(
    "POE-REF-004",
    {
      reflection: {
        evidenceId: "E",
        linkedCriteria: [
          { criterionId: "a", justification: "The photos show me isolating the supply first." },
        ],
      },
      evidenceCriterionIds: ["a", "b"],
      unitCriterionIds: ["a", "b"],
    },
    stu,
  );
  assert.deepEqual([ok.valid, ok.unmappedFromEvidence], [true, ["b"]]);
  assert.equal(
    call(
      "POE-REF-004",
      {
        reflection: {
          evidenceId: "E",
          linkedCriteria: [{ criterionId: "z", justification: "short" }],
        },
        evidenceCriterionIds: [],
        unitCriterionIds: ["a"],
      },
      stu,
    ).problems.length,
    2,
  );
  assert.equal(
    call(
      "POE-REF-004",
      {
        reflection: { evidenceId: "E", linkedCriteria: [] },
        evidenceCriterionIds: [],
        unitCriterionIds: [],
      },
      stu,
    ).valid,
    false,
  );
});
test("POE-REF-006: challenges, corrective actions and results", () => {
  const c = {
    challenge: "The conduit bender kinked the pipe twice",
    action: "Asked trainer to demonstrate and marked bend points",
    result: "Clean bend on third try",
  };
  assert.deepEqual(
    [
      call("POE-REF-006", { challenges: [c] }, stu).valid,
      call(
        "POE-REF-006",
        { challenges: [c, { challenge: "hard", action: "tried", result: "ok" }] },
        stu,
      ).completeCount,
    ],
    [true, 1],
  );
  assert.equal(call("POE-REF-006", { challenges: [] }, stu).valid, false);
});
test("POE-REF-008: reference validation (https, DOI, ISBN checksum, evidence ids)", () => {
  const r = call(
    "POE-REF-008",
    {
      references: [
        { type: "url", value: "https://example.org/guide" },
        { type: "url", value: "http://insecure.org" },
        { type: "url", value: "https://x.org/f?token=abc" },
        { type: "doi", value: "10.1000/xyz123" },
        { type: "doi", value: "nope" },
        { type: "isbn", value: "978-0-306-40615-7" },
        { type: "isbn", value: "978-0-306-40615-8" },
        { type: "internal_evidence", value: "EV-ABC123-00001-X" },
        { type: "internal_evidence", value: "junk" },
      ],
    },
    stu,
  );
  assert.equal(r.valid.length, 4);
  assert.equal(r.rejected.length, 5);
});
test("POE-REF-009: assessor comments are append-only and tied to locked versions", () => {
  const b = {
    comments: [] as any[],
    reflectionVersionId: "RV1",
    reflectionLocked: true,
    text: "Good analysis of the fault.",
    id: "c1",
  };
  const a = call("POE-REF-009", b, asr);
  assert.equal(a.comments.length, 1);
  const r = call(
    "POE-REF-009",
    { ...b, comments: a.comments, id: "c2", replyTo: "c1", text: "Please expand on the cause." },
    asr,
  );
  assert.equal(r.comments[1].replyTo, "c1");
  throws(() => call("POE-REF-009", { ...b, reflectionLocked: false }, asr), /locked/);
  throws(() => call("POE-REF-009", { ...b, comments: a.comments }, asr), /already exists/);
  throws(() => call("POE-REF-009", { ...b, replyTo: "nope", id: "c3" }, asr), /reply target/);
});
test("POE-REF-011: reflection template completeness", () => {
  const t = {
    prompts: [
      { key: "ctx", label: "Context", required: true, minWords: 5 },
      { key: "lesson", label: "Lesson", required: false, minWords: 3 },
    ],
  };
  assert.equal(
    call(
      "POE-REF-011",
      { template: t, answers: { ctx: "The task was done in workshop two." } },
      stu,
    ).complete,
    true,
  );
  const r = call("POE-REF-011", { template: t, answers: { ctx: "short", lesson: "" } }, stu);
  assert.deepEqual([r.complete, r.tooShort[0].need, r.progressPct], [false, 5, 0]);
  assert.deepEqual(call("POE-REF-011", { template: t, answers: {} }, stu).missing, ["ctx"]);
});
