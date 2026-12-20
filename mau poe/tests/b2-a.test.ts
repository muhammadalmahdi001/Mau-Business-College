import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, ev, throws } from "./helpers";
const co = actor("C1", "programme_coordinator");
const stu = actor("L1", "student");
const asr = actor("A1", "internal_assessor");
test("POE-CORE-002: multiple portfolios only within configured limits", () => {
  const ex = [{ programmeId: "P", qualificationId: "Q", state: "active", purpose: "main" }];
  const req = { programmeId: "P", qualificationId: "Q", purpose: "rpl" };
  assert.equal(
    call(
      "POE-CORE-002",
      {
        existing: ex,
        request: req,
        rules: { allowMultiple: false, maxOpen: 3, distinctPurposes: true },
      },
      co,
    ).allowed,
    false,
  );
  assert.equal(
    call(
      "POE-CORE-002",
      {
        existing: ex,
        request: req,
        rules: { allowMultiple: true, maxOpen: 3, distinctPurposes: true },
      },
      co,
    ).allowed,
    true,
  );
  assert.equal(
    call(
      "POE-CORE-002",
      {
        existing: ex,
        request: { ...req, purpose: "main" },
        rules: { allowMultiple: true, maxOpen: 3, distinctPurposes: true },
      },
      co,
    ).allowed,
    false,
  );
  assert.equal(
    call(
      "POE-CORE-002",
      {
        existing: ex,
        request: req,
        rules: { allowMultiple: true, maxOpen: 1, distinctPurposes: false },
      },
      co,
    ).allowed,
    false,
  );
  assert.equal(
    call(
      "POE-CORE-002",
      {
        existing: [{ ...ex[0], state: "archived" }],
        request: req,
        rules: { allowMultiple: false, maxOpen: 1, distinctPurposes: false },
      },
      co,
    ).allowed,
    true,
  );
});
const cur = {
  qualificationId: "Q",
  version: "v2",
  status: "approved",
  effectiveFrom: "2025-01-01",
  effectiveTo: "2026-12-31",
};
test("POE-CORE-006: level and curriculum version must match and be effective", () => {
  assert.equal(
    call(
      "POE-CORE-006",
      {
        qualification: { id: "Q", level: "5" },
        claimedLevel: "5",
        curriculum: cur,
        openedOn: "2026-02-01",
      },
      co,
    ).valid,
    true,
  );
  const r = call(
    "POE-CORE-006",
    {
      qualification: { id: "Q", level: "5" },
      claimedLevel: "6",
      curriculum: { ...cur, status: "draft", qualificationId: "X" },
      openedOn: "2024-01-01",
    },
    co,
  );
  assert.equal(r.problems.length, 4);
  assert.equal(
    call(
      "POE-CORE-006",
      {
        qualification: { id: "Q", level: "5" },
        claimedLevel: "5",
        curriculum: cur,
        openedOn: "2027-06-01",
      },
      co,
    ).valid,
    false,
  );
});
test("POE-CORE-007: required units, unknown units, duplicates and elective bounds", () => {
  const u = [
    { id: "a", required: true },
    { id: "b", required: false, elective: true },
    { id: "c", required: false, elective: true },
  ];
  assert.equal(
    call(
      "POE-CORE-007",
      { curriculumUnits: u, chosenUnitIds: ["a", "b"], electiveMin: 1, electiveMax: 1 },
      co,
    ).valid,
    true,
  );
  const r = call(
    "POE-CORE-007",
    { curriculumUnits: u, chosenUnitIds: ["b", "b", "z"], electiveMin: 2 },
    co,
  );
  assert.deepEqual([r.unknown, r.missingRequired], [["z"], ["a"]]);
  assert.ok(r.problems.length >= 4);
  assert.equal(
    call("POE-CORE-007", { curriculumUnits: u, chosenUnitIds: ["a", "b", "c"], electiveMax: 1 }, co)
      .valid,
    false,
  );
});
test("POE-CORE-014: effective access excludes expired, revoked and future grants", () => {
  const g = [
    { actorId: "a", role: "r", scope: "s" },
    { actorId: "b", role: "r", scope: "s", to: "2026-01-01" },
    { actorId: "c", role: "r", scope: "s", revokedAt: "2026-05-01" },
    { actorId: "d", role: "r", scope: "s", from: "2027-01-01" },
  ];
  const r = call("POE-CORE-014", { learnerId: "L1", grants: g, asOf: "2026-10-01" }, co);
  assert.deepEqual(
    r.effective.map((x: any) => x.actorId),
    ["L1", "a"],
  );
  assert.deepEqual([r.expired, r.revoked, r.notYetActive], [["b"], ["c"], ["d"]]);
  throws(() => call("POE-CORE-014", { learnerId: "L1", grants: [] }, stu), /role/);
});
const cfg = { bodyId: "B", pattern: "^\\d{8}$", checksum: "luhn", verified: false };
test("POE-ID-003: candidate number pattern and optional Luhn from configuration", () => {
  assert.equal(
    call(
      "POE-ID-003",
      { candidateNo: " 7992 7398 713", config: { ...cfg, pattern: "^\\d{11}$" } },
      stu,
    ).valid,
    true,
  );
  const r = call("POE-ID-003", { candidateNo: "12345678", config: cfg }, stu);
  assert.equal(r.valid, false);
  assert.equal(r.configVerified, false);
  assert.equal(call("POE-ID-003", { candidateNo: "AB12", config: cfg }, stu).problems.length, 2);
  assert.equal(
    call(
      "POE-ID-003",
      { candidateNo: "ab-1", config: { bodyId: "B", pattern: "^AB-\\d$", verified: true } },
      stu,
    ).normalised,
    "AB-1",
  );
});
const rules = {
  mimes: ["image/jpeg"],
  minWidth: 300,
  minHeight: 400,
  maxBytes: 500000,
  maxAgeDays: 365,
  aspectMin: 0.7,
  aspectMax: 0.85,
};
test("POE-ID-006: photograph rules", () => {
  const ph = {
    mime: "image/jpeg",
    widthPx: 600,
    heightPx: 800,
    sizeBytes: 100000,
    takenOn: "2026-06-01",
  };
  assert.equal(call("POE-ID-006", { photo: ph, rules, asOf: "2026-10-01" }, stu).valid, true);
  assert.equal(
    call(
      "POE-ID-006",
      {
        photo: { ...ph, mime: "image/gif", widthPx: 100, sizeBytes: 9e6, takenOn: "2020-01-01" },
        rules,
        asOf: "2026-10-01",
      },
      stu,
    ).problems.length >= 4,
    true,
  );
  assert.equal(
    call("POE-ID-006", { photo: { ...ph, takenOn: "2027-01-01" }, rules, asOf: "2026-10-01" }, stu)
      .valid,
    false,
  );
});
test("POE-ID-007: centre must exist, be active, registered for the body and valid on the date", () => {
  const reg = [
    { code: "C1", status: "active", validFrom: "2025-01-01", bodyIds: ["B"] },
    { code: "C2", status: "suspended", validFrom: "2025-01-01", bodyIds: ["B"] },
  ];
  const t = (code: string, body = "B", d = "2026-01-01") =>
    call("POE-ID-007", { centreCode: code, bodyId: body, onDate: d, registry: reg }, co);
  assert.equal(t("c1").valid, true);
  assert.match(t("C9").reason, /not in the supplied registry/);
  assert.match(t("C2").reason, /suspended/);
  assert.match(t("C1", "Z").reason, /not registered/);
  assert.match(t("C1", "B", "2024-01-01").reason, /not valid/);
});
test("POE-ID-008: date ordering, programme window and lateness", () => {
  const base = { openedOn: "2026-02-01", programmeStart: "2026-01-15" };
  const ok = call("POE-ID-008", { ...base, submittedOn: "2026-03-01", deadline: "2026-02-28" });
  assert.equal(ok.valid, true);
  assert.equal(ok.late, true);
  assert.equal(ok.daysOpen, 28);
  assert.equal(
    call("POE-ID-008", {
      openedOn: "2026-01-01",
      programmeStart: "2026-01-15",
      submittedOn: "2025-12-01",
    }).problems.length,
    2,
  );
  assert.equal(call("POE-ID-008", { ...base, programmeEnd: "2026-01-31" }).valid, false);
});
test("POE-MAP-001: qualification registry validation", () => {
  const e = (o: any = {}) => ({
    id: "Q1",
    title: "Business Management",
    level: 5,
    bodyId: "B",
    status: "approved",
    ...o,
  });
  assert.equal(
    call("POE-MAP-001", { entries: [e(), e({ id: "Q2", title: "Accountancy" })] }, co).valid,
    true,
  );
  const r = call(
    "POE-MAP-001",
    { entries: [e(), e(), e({ id: "Q3", title: "x", level: 12, credits: -1 })] },
    co,
  );
  assert.ok(r.problems.length >= 5);
});
test("POE-MAP-002: curriculum versions must not overlap; gaps reported", () => {
  const v = (version: string, from: string, to?: string) => ({
    qualificationId: "Q",
    version,
    effectiveFrom: from,
    effectiveTo: to,
    status: "approved",
  });
  assert.equal(
    call(
      "POE-MAP-002",
      { versions: [v("1", "2024-01-01", "2024-12-31"), v("2", "2025-01-01")] },
      co,
    ).valid,
    true,
  );
  assert.equal(
    call(
      "POE-MAP-002",
      { versions: [v("1", "2024-01-01", "2025-06-30"), v("2", "2025-01-01")] },
      co,
    ).overlaps.length,
    1,
  );
  assert.equal(
    call(
      "POE-MAP-002",
      { versions: [v("1", "2024-01-01", "2024-03-01"), v("2", "2025-01-01")] },
      co,
    ).gaps.length,
    1,
  );
  assert.deepEqual(
    call("POE-MAP-002", { versions: [v("1", "2024-01-01"), v("1", "2025-01-01")] }, co)
      .duplicateVersions,
    ["Q@1"],
  );
});
test("POE-MAP-003: unit codes, hours and acyclic prerequisites", () => {
  const u = (id: string, pre: string[] = []) => ({
    id,
    code: id.toUpperCase(),
    title: "Unit title",
    nominalHours: 40,
    prerequisites: pre,
  });
  const ok = call("POE-MAP-003", { units: [u("a"), u("b", ["a"])] }, co);
  assert.equal(ok.valid, true);
  assert.equal(ok.totalHours, 80);
  const bad = call("POE-MAP-003", { units: [u("a", ["b"]), u("b", ["a"])] }, co);
  assert.equal(bad.valid, false);
  assert.deepEqual(bad.cycle, ["a", "b", "a"]);
  assert.equal(call("POE-MAP-003", { units: [u("a", ["zz"])] }, co).valid, false);
  assert.equal(call("POE-MAP-003", { units: [u("a")], codePattern: "^X" }, co).valid, false);
});
test("POE-MAP-005: standard versions chain, current version and sources", () => {
  const s = (id: string, v: string, from: string, sup?: string, src = "official-ref") => ({
    id,
    standardCode: "OS1",
    version: v,
    effectiveFrom: from,
    supersedes: sup,
    sourceReference: src,
  });
  const ok = call(
    "POE-MAP-005",
    { standards: [s("a", "1", "2020-01-01"), s("b", "2", "2024-01-01", "a")], asOf: "2026-01-01" },
    co,
  );
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.currentByCode, { OS1: "b" });
  assert.equal(
    call(
      "POE-MAP-005",
      {
        standards: [s("a", "1", "2020-01-01"), s("b", "2", "2019-01-01", "a")],
        asOf: "2026-01-01",
      },
      co,
    ).valid,
    false,
  );
  assert.equal(
    call(
      "POE-MAP-005",
      { standards: [s("a", "1", "2020-01-01", undefined, " ")], asOf: "2026-01-01" },
      co,
    ).valid,
    false,
  );
  assert.equal(
    call(
      "POE-MAP-005",
      { standards: [s("a", "1", "2020-01-01"), s("b", "2", "2021-01-01")], asOf: "2026-01-01" },
      co,
    ).valid,
    false,
  );
});
test("POE-MAP-007: criteria numbering, element linkage and statement quality", () => {
  const c = (code: string, el = "1", text = "Tools are selected correctly for the task") => ({
    code,
    elementCode: el,
    text,
  });
  assert.equal(
    call("POE-MAP-007", { elements: [{ code: "1" }], criteria: [c("1.1"), c("1.2")] }, co).valid,
    true,
  );
  const r = call(
    "POE-MAP-007",
    {
      elements: [{ code: "1" }, { code: "2" }],
      criteria: [c("1.1"), c("1.3"), c("1.3"), c("3.1", "3", "short")],
    },
    co,
  );
  assert.equal(r.valid, false);
  assert.ok(
    r.problems.some((p: string) => /gap/.test(p)) &&
      r.problems.some((p: string) => /no criteria/.test(p)) &&
      r.problems.some((p: string) => /duplicate/.test(p)),
  );
});
test("POE-MAP-012: evidence requirements by kind, count and observed item", () => {
  const req = [
    {
      criterionId: "C1",
      acceptableKinds: ["observation", "document"],
      minItems: 2,
      requiresObserved: true,
    },
  ];
  const r = call("POE-MAP-012", {
    requirements: req,
    evidence: [ev({ kind: "document" }), ev({ id: "E2", kind: "photo" })],
  });
  assert.equal(r[0].met, false);
  assert.equal(r[0].found, 1);
  assert.equal(r[0].reasons.length, 2);
  assert.equal(
    call("POE-MAP-012", {
      requirements: req,
      evidence: [ev({ kind: "document" }), ev({ id: "E2", kind: "observation" })],
    })[0].met,
    true,
  );
});
test("POE-MAP-019: portfolios on superseded or unknown curriculum versions", () => {
  const r = call(
    "POE-MAP-019",
    {
      portfolios: [
        { id: "a", curriculumVersion: "v2", state: "active" },
        { id: "b", curriculumVersion: "v1", state: "active" },
        { id: "c", curriculumVersion: "v1", state: "verified" },
        { id: "d", curriculumVersion: "v9", state: "active" },
      ],
      versions: [
        { version: "v1", status: "retired", supersededBy: "v2" },
        { version: "v2", status: "approved" },
      ],
      asOf: "2026-10-01",
    },
    co,
  );
  assert.deepEqual(r.onCurrent, ["a"]);
  assert.deepEqual(
    r.onSuperseded.map((x: any) => [x.id, x.migrationRequired]),
    [
      ["b", true],
      ["c", false],
    ],
  );
  assert.deepEqual(r.unknownVersion, ["d"]);
});
test("POE-MAP-028: mapping change needs three different people and notes", () => {
  const r0 = { id: "R", status: "proposed", proposedBy: "P1", history: [] };
  throws(
    () =>
      call(
        "POE-MAP-028",
        { request: r0, to: "reviewed", note: "Looks right to me" },
        actor("P1", "internal_verifier"),
      ),
    /differ from the proposer/,
  );
  const r1 = call(
    "POE-MAP-028",
    { request: r0, to: "reviewed", note: "Mapping is consistent" },
    actor("V1", "internal_verifier"),
  );
  assert.equal(r1.reviewedBy, "V1");
  throws(
    () =>
      call(
        "POE-MAP-028",
        { request: r1, to: "approved", note: "Approving it now" },
        actor("V1", "internal_verifier"),
      ),
    /differ/,
  );
  const r2 = call(
    "POE-MAP-028",
    { request: r1, to: "approved", note: "Approved after review" },
    actor("Q1", "qa_officer"),
  );
  assert.equal(r2.history.length, 2);
  throws(
    () =>
      call(
        "POE-MAP-028",
        { request: r2, to: "rejected", note: "Too late to reject" },
        actor("Q1", "qa_officer"),
      ),
    /cannot move/,
  );
  throws(() =>
    call(
      "POE-MAP-028",
      { request: r0, to: "reviewed", note: "ok" },
      actor("V1", "internal_verifier"),
    ),
  );
});
