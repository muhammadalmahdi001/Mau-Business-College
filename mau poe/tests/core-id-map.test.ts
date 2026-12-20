import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, ev, cr, throws } from "./helpers";
const stu = actor("L1", "student");
const asr = actor("A1", "internal_assessor");
const ver = actor("V1", "internal_verifier");
const reg = actor("R1", "registrar");
test("POE-CORE-003: generates verifiable unique ids and rejects tampered ones", () => {
  const a = call("POE-CORE-003", { op: "generate" }).id;
  const b = call("POE-CORE-003", { op: "generate" }).id;
  assert.notEqual(a, b);
  assert.equal(call("POE-CORE-003", { op: "verify", id: a }).valid, true);
  assert.equal(
    call("POE-CORE-003", { op: "verify", id: a.slice(0, -1) + (a.endsWith("0") ? "1" : "0") })
      .valid,
    false,
  );
});
test("POE-CORE-004: validates pattern and blocks registration number clash", () => {
  assert.equal(
    call("POE-CORE-004", { registrationNo: " mbc/123456/24 ", learnerId: "L1" }).normalised,
    "MBC/123456/24",
  );
  throws(() => call("POE-CORE-004", { registrationNo: "bad", learnerId: "L1" }));
  throws(
    () =>
      call("POE-CORE-004", {
        registrationNo: "MBC/1234/24",
        learnerId: "L2",
        existing: [{ registrationNo: "MBC/1234/24", learnerId: "L1" }],
      }),
    /different learner/,
  );
});
const tpl = {
  id: "T",
  version: "1.0.0",
  status: "published",
  programmeId: "PR",
  qualificationId: "Q",
  curriculumVersion: "v1",
  unitIds: ["U1"],
  sections: [{ key: "cover", title: "Cover", mandatory: true }],
};
test("POE-CORE-008: instantiates draft portfolio from a published template only", () => {
  const r = call("POE-CORE-008", {
    template: tpl,
    portfolioId: "P1",
    learner: { id: "L1", registrationNo: "R" },
  });
  assert.equal(r.portfolio.state, "draft");
  assert.equal(r.sections[0].filled, false);
  throws(() =>
    call("POE-CORE-008", {
      template: { ...tpl, status: "draft" },
      portfolioId: "P1",
      learner: { id: "L1", registrationNo: "R" },
    }),
  );
});
test("POE-CORE-009: semver bump from diff; published templates spawn a new draft", () => {
  const r = call("POE-CORE-009", {
    current: { version: "1.2.0", status: "published", sections: [{ key: "a", mandatory: true }] },
    proposed: [
      { key: "a", mandatory: true },
      { key: "b", mandatory: false },
    ],
  });
  assert.equal(r.bump, "minor");
  assert.equal(r.newVersion, "1.3.0");
  assert.equal(r.createsNewDraft, true);
  assert.equal(
    call("POE-CORE-009", {
      current: { version: "1.2.0", status: "draft", sections: [{ key: "a", mandatory: true }] },
      proposed: [],
    }).bump,
    "major",
  );
});
test("POE-CORE-011: lists transitions available to the actor", () => {
  const r = call("POE-CORE-011", { state: "active" }, stu);
  assert.deepEqual(
    r.map((x: any) => x.to),
    ["submitted"],
  );
  assert.equal(call("POE-CORE-011", { state: "verified" }, stu).length, 0);
});
test("POE-CORE-012: enforces transitions, roles, reasons and verifier independence", () => {
  const p = { id: "P", state: "active", learnerId: "L1" };
  assert.equal(call("POE-CORE-012", { portfolio: p, to: "submitted" }, stu).to, "submitted");
  throws(() => call("POE-CORE-012", { portfolio: p, to: "verified" }, ver), /not defined/);
  throws(
    () => call("POE-CORE-012", { portfolio: p, to: "submitted" }, actor("L2", "student")),
    /own portfolio/,
  );
  throws(
    () => call("POE-CORE-012", { portfolio: { ...p, state: "under_review" }, to: "returned" }, asr),
    /reason/,
  );
  throws(
    () =>
      call(
        "POE-CORE-012",
        { portfolio: { ...p, state: "under_review", assessorId: "V1" }, to: "verified" },
        ver,
      ),
    /independent/,
  );
});
test("POE-CORE-013: produces field-level change entries and ignores updatedAt", () => {
  const r = call("POE-CORE-013", {
    before: { a: 1, b: { x: 1 }, updatedAt: "x" },
    after: { a: 2, b: { x: 1 }, updatedAt: "y" },
  });
  assert.equal(r.changes.length, 1);
  assert.equal(r.changes[0].field, "a");
  assert.equal(call("POE-CORE-013", { before: { a: 1 }, after: { a: 1 } }).entry, null);
});
test("POE-CORE-015: clones structure only and counts dropped private content", () => {
  const r = call("POE-CORE-015", {
    source: {
      unitIds: ["U1"],
      sections: [
        {
          key: "s",
          title: "S",
          mandatory: true,
          evidenceIds: ["e1", "e2"],
          reflections: ["r"],
          annotations: [],
        },
      ],
    },
  });
  assert.deepEqual(r.dropped, { evidence: 2, reflections: 1, annotations: 0 });
  assert.equal("evidenceIds" in r.structure[0], false);
});
test("POE-CORE-016: separates carried-over from historical evidence on transfer", () => {
  const r = call("POE-CORE-016", {
    portfolio: { id: "P", unitIds: ["U1", "U2"], state: "active" },
    evidence: [
      { id: "e1", unitIds: ["U1"] },
      { id: "e2", unitIds: ["U2"] },
    ],
    target: { programmeId: "X", unitIds: ["U1", "U3"] },
    authorisedBy: "R1",
    reason: "approved transfer to new programme",
  });
  assert.deepEqual(r.carriedOver, ["e1"]);
  assert.deepEqual(r.historicalOnly, ["e2"]);
  assert.deepEqual(r.unitsToAdd, ["U3"]);
  throws(() =>
    call("POE-CORE-016", {
      portfolio: { id: "P", unitIds: [], state: "verified" },
      evidence: [],
      target: { programmeId: "X", unitIds: [] },
      authorisedBy: "R",
      reason: "long enough reason",
    }),
  );
});
test("POE-CORE-017: never deletes mappings; retired criteria become legacy", () => {
  const r = call("POE-CORE-017", {
    mappings: [
      { evidenceId: "e", criterionId: "c1", curriculumVersion: "v1" },
      { evidenceId: "e", criterionId: "c2", curriculumVersion: "v1" },
    ],
    newVersion: "v2",
    currentCriterionIds: ["c1"],
  });
  assert.equal(r.legacy.length, 1);
  assert.equal(r.current.length + r.legacy.length, 2);
});
test("POE-CORE-018: closure needs verified state and no open items; reopen is limited", () => {
  assert.equal(
    call("POE-CORE-018", { action: "close", state: "verified", reason: "cohort completed fully" })
      .to,
    "archived",
  );
  throws(() =>
    call("POE-CORE-018", {
      action: "close",
      state: "verified",
      reason: "cohort completed fully",
      openReviews: 1,
    }),
  );
  assert.equal(
    call("POE-CORE-018", {
      action: "reopen",
      state: "archived",
      reason: "correction required by body",
      reopenCount: 1,
    }).reopenCount,
    2,
  );
  throws(
    () =>
      call("POE-CORE-018", {
        action: "reopen",
        state: "archived",
        reason: "correction required by body",
        reopenCount: 2,
      }),
    /limit/,
  );
});
test("POE-CORE-019: completeness is weighted and labelled administrative", () => {
  const r = call("POE-CORE-019", {
    criteria: [cr("C1"), cr("C2")],
    evidence: [ev()],
    sections: [{ key: "a", mandatory: true, filled: true }],
    declarationsRequired: 2,
    declarationsSigned: 1,
  });
  assert.equal(r.criteriaPct, 50);
  assert.equal(r.overallPct, 50 * 0.7 + 100 * 0.2 + 50 * 0.1);
  assert.match(r.label, /not a competence/);
});
test("POE-CORE-020: summarises audit events and spots out-of-order entries", () => {
  const r = call("POE-CORE-020", {
    events: [
      { at: "2026-01-02", actor: "a", action: "x" },
      { at: "2026-01-01", actor: "b", action: "x" },
    ],
  });
  assert.equal(r.total, 2);
  assert.equal(r.byAction.x, 2);
  assert.equal(r.outOfOrder, 1);
});

test("POE-ID-009: builds title page rows and reports missing required fields", () => {
  const r = call("POE-ID-009", {
    template: {
      fields: [
        { key: "name", label: "Name", required: true },
        { key: "centre", label: "Centre", required: true },
      ],
    },
    data: { name: "A B" },
  });
  assert.deepEqual(r.missing, ["centre"]);
  assert.equal(r.rows[1].value, "-");
});
test("POE-ID-010: flags missing and implausible identity fields", () => {
  const r = call("POE-ID-010", {
    identity: { officialNames: "Single", registrationNo: "R" },
    require: { candidateNo: true },
  });
  assert.equal(r.valid, false);
  assert.ok(r.missing.includes("qualificationId") && r.missing.includes("candidateNo"));
  assert.equal(
    call("POE-ID-010", {
      identity: { officialNames: "Ann Bee", registrationNo: "R", qualificationId: "Q" },
      require: {},
    }).valid,
    true,
  );
});
test("POE-ID-012: appends correction history and refuses protected identifiers", () => {
  const r = call(
    "POE-ID-012",
    {
      record: { officialNames: "A" },
      patch: { officialNames: "A B" },
      reason: "spelling corrected per ID",
      history: [],
    },
    reg,
  );
  assert.equal(r.history.length, 1);
  assert.equal(r.history[0].from, "A");
  throws(
    () =>
      call(
        "POE-ID-012",
        { record: {}, patch: { candidateNo: "X" }, reason: "attempt to change id", history: [] },
        reg,
      ),
    /protected/,
  );
});
test("POE-ID-013: only registrar/system admin may touch protected fields", () => {
  assert.equal(call("POE-ID-013", { fields: ["candidateNo"] }, asr).allowed, false);
  assert.equal(call("POE-ID-013", { fields: ["candidateNo"] }, reg).allowed, true);
  assert.equal(call("POE-ID-013", { fields: ["title"] }, asr).allowed, true);
});
test("POE-ID-014: candidate number change needs a different approver executing it and a body reference", () => {
  const base = {
    current: "A1",
    next: "A2",
    reason: "body re-issued number",
    requestedBy: "R2",
    approvedBy: "R1",
    bodyReference: "REF-9",
    history: [],
  };
  assert.equal(call("POE-ID-014", base, reg).history.length, 1);
  throws(
    () => call("POE-ID-014", { ...base, approvedBy: "R2" }, actor("R2", "registrar")),
    /different officer/,
  );
  throws(() => call("POE-ID-014", { ...base, bodyReference: "" }, reg), /reference/);
});
test("POE-ID-015: exports only the allow-listed fields per purpose", () => {
  const r = call("POE-ID-015", {
    record: { officialNames: "A B", candidateNo: "C1", phone: "07" },
    purpose: "external",
  });
  assert.deepEqual(Object.keys(r.record), ["candidateNo"]);
  assert.deepEqual(r.removed.sort(), ["officialNames", "phone"]);
});

const P = { id: "P1", curriculumVersion: "v1", unitIds: ["U1"] };
test("POE-MAP-013: adds idempotently, validates portfolio/version, locks accepted evidence", () => {
  const e = { id: "E1", portfolioId: "P1", status: "draft", criterionIds: [] };
  const r = call(
    "POE-MAP-013",
    {
      evidence: e,
      criterion: { ...cr("C1"), curriculumVersion: "v1" },
      portfolio: P,
      action: "add",
    },
    stu,
  );
  assert.deepEqual(r.criterionIds, ["C1"]);
  assert.equal(
    call(
      "POE-MAP-013",
      {
        evidence: { ...e, criterionIds: ["C1"] },
        criterion: cr("C1"),
        portfolio: P,
        action: "add",
      },
      stu,
    ).changed,
    false,
  );
  throws(
    () =>
      call(
        "POE-MAP-013",
        {
          evidence: { ...e, status: "accepted" },
          criterion: cr("C1"),
          portfolio: P,
          action: "add",
        },
        stu,
      ),
    /cannot be re-mapped/,
  );
  throws(
    () =>
      call(
        "POE-MAP-013",
        {
          evidence: e,
          criterion: { ...cr("C1"), curriculumVersion: "v0" },
          portfolio: P,
          action: "add",
        },
        stu,
      ),
    /curriculum/,
  );
});
test("POE-MAP-015: finds uncovered criteria and distinguishes unusable evidence", () => {
  const r = call("POE-MAP-015", {
    criteria: [cr("C1"), cr("C2"), cr("C3")],
    evidence: [ev(), ev({ id: "E2", criterionIds: ["C2"], status: "rejected" })],
  });
  assert.deepEqual(
    r.map((x: any) => [x.criterionId, x.reason]),
    [
      ["C2", "only_unusable_evidence"],
      ["C3", "no_evidence"],
    ],
  );
});
test("POE-MAP-016: reports unmapped evidence and unknown criteria", () => {
  const r = call("POE-MAP-016", {
    criteria: [cr("C1")],
    evidence: [
      ev(),
      ev({ id: "E2", criterionIds: [] }),
      ev({ id: "E3", criterionIds: ["ZZ"] }),
      ev({ id: "E4", criterionIds: [], status: "withdrawn" }),
    ],
  });
  assert.deepEqual(
    r.map((x: any) => x.problem),
    ["no_mapping", "unknown_criterion"],
  );
});
test("POE-MAP-017: detects partial clusters", () => {
  const units = [
    { id: "a", code: "a", required: true, clusterId: "K" },
    { id: "b", code: "b", required: true, clusterId: "K" },
    { id: "c", code: "c", required: true, clusterId: "M" },
  ];
  const r = call("POE-MAP-017", { units, selectedUnitIds: ["a", "c"] });
  assert.deepEqual(r.complete, ["M"]);
  assert.deepEqual(r.partial, [{ clusterId: "K", missing: ["b"] }]);
});
test("POE-MAP-018: blocks omission of required units unless waived with approval", () => {
  const u = [
    { id: "a", code: "a", required: true },
    { id: "b", code: "b", required: true },
  ];
  assert.equal(call("POE-MAP-018", { requiredUnits: u, portfolioUnitIds: ["a"] }).ok, false);
  assert.equal(
    call("POE-MAP-018", {
      requiredUnits: u,
      portfolioUnitIds: ["a"],
      waivers: [{ unitId: "b", approvedBy: "Q" }],
    }).ok,
    true,
  );
});
test("POE-MAP-020: closes the old mapping instead of deleting it", () => {
  const r = call("POE-MAP-020", {
    mappings: [{ evidenceId: "E", criterionId: "C1", validFrom: "2026-01-01" }],
    evidenceId: "E",
    fromCriterionId: "C1",
    toCriterionId: "C2",
    approvedBy: "V1",
    reason: "better fit",
  });
  assert.equal(r.length, 2);
  assert.ok(r[0].validTo);
  assert.equal(r[1].criterionId, "C2");
});
test("POE-MAP-021: applies unit-specific and default thresholds", () => {
  const r = call("POE-MAP-021", {
    criteria: [cr("C1", "U1"), cr("C2", "U1"), cr("C3", "U2")],
    evidence: [ev({ criterionIds: ["C1", "C3"] })],
    thresholds: { default: 100, unit: { U1: 50 } },
  });
  const u1 = r.find((x: any) => x.unitId === "U1");
  assert.equal(u1.met, true);
  assert.equal(r.find((x: any) => x.unitId === "U2").met, true);
  assert.deepEqual(
    call("POE-MAP-021", { criteria: [cr("C1")], evidence: [], thresholds: { default: 100 } })[0]
      .shortCriteria,
    ["C1"],
  );
});
test("POE-MAP-022: coverage is not verified competence", () => {
  const r = call("POE-MAP-022", {
    criteria: [cr("C1"), cr("C2"), cr("C3")],
    evidence: [ev({ criterionIds: ["C1", "C2"] })],
    decisions: [
      { criterionId: "C1", outcome: "competent", status: "final" },
      { criterionId: "C2", outcome: "competent", status: "recommended" },
    ],
  });
  assert.deepEqual(
    r.map((x: any) => x.state),
    ["verified_competent", "covered_unverified", "no_coverage"],
  );
});
test("POE-MAP-023: builds an evidence x criterion matrix with totals", () => {
  const r = call("POE-MAP-023", {
    criteria: [cr("C1"), cr("C2")],
    evidence: [ev({ criterionIds: ["C1", "C2"] }), ev({ id: "E2", criterionIds: ["C1"] })],
  });
  assert.deepEqual(r.columnTotals, [2, 1]);
  assert.deepEqual(r.rows[0].cells, [true, true]);
});
test("POE-MAP-024: produces unit-level coverage rows", () => {
  const r = call("POE-MAP-024", {
    units: [{ id: "U1", code: "U1", required: true }],
    criteria: [cr("C1"), cr("C2")],
    evidence: [ev()],
  });
  assert.deepEqual([r[0].criteriaTotal, r[0].criteriaCovered, r[0].uncovered], [2, 1, ["C2"]]);
});
test("POE-MAP-025: aggregates programme completion", () => {
  const r = call("POE-MAP-025", {
    portfolios: [
      { id: "a", programmeId: "P", unitsTotal: 4, unitsDecidedCompetent: 4, unitsCovered: 4 },
      { id: "b", programmeId: "P", unitsTotal: 4, unitsDecidedCompetent: 0, unitsCovered: 2 },
    ],
  });
  assert.equal(r[0].fullyCompetent, 1);
  assert.equal(r[0].avgCoveredPct, 75);
});
test("POE-MAP-026: parses CSV with quotes and reports bad rows by line", () => {
  const r = call("POE-MAP-026", {
    csv: 'unit_code,criterion_code,description,required\r\nU1,1.1,"Do, then check",true\r\nU1,,x,true\r\nU1,1.3,y,maybe\r\n',
  });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].description, "Do, then check");
  assert.deepEqual(
    r.errors.map((e: any) => e.line),
    [3, 4],
  );
  throws(() => call("POE-MAP-026", { csv: "a,b\n1,2" }), /missing columns/);
});
test("POE-MAP-027: validates unit codes, patterns and duplicates", () => {
  const rows = [
    { unitCode: "U1", criterionCode: "1", description: "", required: true, line: 2 },
    { unitCode: "U1", criterionCode: "1", description: "", required: true, line: 3 },
    { unitCode: "U9", criterionCode: "1", description: "", required: true, line: 4 },
  ];
  const r = call("POE-MAP-027", { rows, knownUnitCodes: ["U1"] });
  assert.equal(r.valid.length, 1);
  assert.equal(r.errors.length, 2);
});
