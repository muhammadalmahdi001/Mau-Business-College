import test from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws, ev, cr } from "../helpers";

const stu = actor("L1", "student");
const co = actor("C1", "programme_coordinator");

const registry = [
  {
    programmeId: "PRG1",
    qualificationId: "Q1",
    curriculumVersions: ["1", "2"],
    validFrom: "2026-01-01",
    validTo: "2027-12-31",
  },
];
const portfolio = (state: string) => ({
  id: "P1",
  state,
  programmeId: "PRG1",
  qualificationId: "Q1",
  curriculumVersion: "1",
});
const target = { programmeId: "PRG1", qualificationId: "Q1", curriculumVersion: "2" };

test("POE-CORE-005: an active portfolio cannot change curriculum without a real reason, a locked one cannot change at all, and the registration must be in force", () => {
  const noReason = call(
    "POE-CORE-005",
    { portfolio: portfolio("active"), target, registry, asOf: "2026-10-01", reason: "too short" },
    co,
  );
  assert.equal(noReason.allowed, false);
  assert.equal(noReason.requiresReason, true);
  assert.match(noReason.problems.join(" "), /reason of at least 15 characters/);
  const locked = call(
    "POE-CORE-005",
    {
      portfolio: portfolio("under_review"),
      target,
      registry,
      asOf: "2026-10-01",
      reason: "Cohort moved to the revised curriculum",
    },
    co,
  );
  assert.equal(locked.allowed, false);
  assert.match(locked.problems.join(" "), /under_review.*can no longer be changed/);
  const early = call(
    "POE-CORE-005",
    { portfolio: portfolio("draft"), target, registry, asOf: "2025-06-01" },
    co,
  );
  assert.equal(early.allowed, false);
  assert.match(early.problems.join(" "), /not yet in force/);
  throws(
    () =>
      call(
        "POE-CORE-005",
        { portfolio: portfolio("draft"), target, registry, asOf: "next tuesday" },
        co,
      ),
    /asOf must be a valid date/,
  );
  throws(
    () =>
      call(
        "POE-CORE-005",
        { portfolio: portfolio("draft"), target, registry, asOf: "2026-10-01" },
        stu,
      ),
    /role not permitted/,
  );
});

test("POE-CORE-009: a template version must be semver, an unchanged proposal makes no new draft, and a student may not version templates", () => {
  const current = {
    version: "1.2.0",
    status: "published" as const,
    sections: [
      { key: "a", mandatory: true },
      { key: "b", mandatory: false },
    ],
  };
  throws(
    () =>
      call(
        "POE-CORE-009",
        { current: { ...current, version: "v1" }, proposed: current.sections },
        co,
      ),
    /version must be semver/,
  );
  const same = call("POE-CORE-009", { current, proposed: current.sections }, co);
  assert.equal(same.createsNewDraft, false);
  assert.equal(same.bump, "none");
  assert.equal(same.newVersion, "1.2.0");
  const dropMandatory = call(
    "POE-CORE-009",
    { current, proposed: [{ key: "b", mandatory: false }] },
    co,
  );
  assert.equal(dropMandatory.bump, "major");
  assert.equal(dropMandatory.newVersion, "2.0.0");
  assert.deepEqual(dropMandatory.removed, ["a"]);
  const draftEdit = call(
    "POE-CORE-009",
    { current: { ...current, status: "draft" }, proposed: [{ key: "b", mandatory: false }] },
    co,
  );
  assert.equal(
    draftEdit.createsNewDraft,
    false,
    "a draft is edited in place, only a published template spawns a new draft",
  );
  throws(
    () => call("POE-CORE-009", { current, proposed: current.sections }, stu),
    /role not permitted/,
  );
});

test("POE-CORE-011: a learner is offered only the transitions their role may take, and terminal or unknown states offer none", () => {
  const learnerOnVerified = call("POE-CORE-011", { state: "verified" }, stu);
  const canArchive = learnerOnVerified.some((t: any) => t.to === "archived");
  assert.equal(canArchive, false);
  const learnerOnReview = call("POE-CORE-011", { state: "under_review" }, stu);
  assert.ok(
    !learnerOnReview.some((t: any) => t.to === "verified" || t.to === "returned"),
    "a student must never be offered verify/return",
  );
  const registrar = call("POE-CORE-011", { state: "verified" }, actor("R1", "registrar"));
  assert.deepEqual(
    registrar.map((t: any) => t.to),
    ["archived"],
  );
  assert.ok(
    !call("POE-CORE-011", { state: "archived" }, actor("R1", "registrar", "system_admin")).length,
    "archived has no way out",
  );
  assert.ok(!call("POE-CORE-011", { state: "no_such_state" }, actor("R1", "registrar")).length);
  const withdraw = call(
    "POE-CORE-011",
    { state: "active" },
    actor("C1", "programme_coordinator"),
  ).find((t: any) => t.to === "withdrawn");
  assert.equal(withdraw.requiresReason, true);
});

test("POE-CORE-017: mappings to retired criteria are never deleted but are not counted as current, and a student cannot run the migration", () => {
  const mappings = [
    { evidenceId: "e1", criterionId: "c1", curriculumVersion: "v1" },
    { evidenceId: "e1", criterionId: "c2", curriculumVersion: "v1" },
  ];
  const r = call("POE-CORE-017", { mappings, newVersion: "v2", currentCriterionIds: ["c1"] }, co);
  assert.deepEqual(
    r.legacy.map((m: any) => m.criterionId),
    ["c2"],
  );
  assert.equal(r.legacy[0].curriculumVersion, "v1", "legacy mapping keeps its original version");
  const retiredIsCurrent = r.current.some((m: any) => m.criterionId === "c2");
  assert.equal(retiredIsCurrent, false);
  assert.equal(r.current.length + r.legacy.length, mappings.length, "nothing is deleted");
  assert.equal(
    r.unaffected,
    0,
    "a c1 mapping still on v1 is current but not yet on the new version",
  );
  throws(
    () => call("POE-CORE-017", { mappings, newVersion: "v2", currentCriterionIds: ["c1"] }, stu),
    /role not permitted/,
  );
});

test("POE-CORE-019: draft or rejected evidence, unfilled mandatory sections and unsigned declarations do not count towards completeness", () => {
  const r = call("POE-CORE-019", {
    criteria: [cr("C1"), cr("C2"), cr("C3", "U1", false)],
    evidence: [
      ev({ id: "E1", status: "draft", criterionIds: ["C1"] }),
      ev({ id: "E2", status: "rejected", criterionIds: ["C2"] }),
    ],
    sections: [
      { key: "a", mandatory: true, filled: false },
      { key: "b", mandatory: false, filled: true },
    ],
    declarationsRequired: 2,
    declarationsSigned: 0,
  });
  assert.equal(r.criteriaPct, 0);
  assert.equal(r.sectionsPct, 0);
  assert.equal(r.declarationsPct, 0);
  assert.equal(r.overallPct, 0);
  assert.notEqual(r.overallPct, 100);
  assert.match(r.label, /not a competence outcome/);
  const part = call("POE-CORE-019", {
    criteria: [cr("C1"), cr("C2")],
    evidence: [ev({ criterionIds: ["C1"] })],
    sections: [],
    declarationsRequired: 1,
    declarationsSigned: 5,
  });
  assert.equal(part.criteriaPct, 50);
  assert.equal(part.declarationsPct, 100, "extra signatures cannot push completeness past 100");
  assert.ok(part.overallPct < 100);
});

test("POE-CORE-020: audit summaries are refused for learners, flag out-of-order entries, and say nothing is there for an empty log", () => {
  throws(() => call("POE-CORE-020", { events: [] }, stu), /role not permitted/);
  const empty = call("POE-CORE-020", { events: [] }, actor("Q1", "qa_officer"));
  assert.equal(empty.total, 0);
  assert.equal(empty.first, undefined);
  assert.equal(empty.outOfOrder, 0);
  const r = call(
    "POE-CORE-020",
    {
      events: [
        { at: "2026-02-01", actor: "a", action: "x" },
        { at: "2026-01-01", actor: "b", action: "x" },
        { at: "2026-03-01", actor: "a", action: "y" },
      ],
    },
    actor("Q1", "qa_officer"),
  );
  assert.equal(r.outOfOrder, 1);
  assert.equal(r.first, "2026-01-01");
  assert.equal(r.last, "2026-03-01");
  assert.deepEqual(r.byActor, { a: 2, b: 1 });
});
