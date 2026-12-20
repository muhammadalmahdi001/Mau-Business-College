import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
import { canonicalJson, sha256Hex } from "../src/backend/core/hash";
const asr = actor("A1", "internal_assessor");
const co = actor("C1", "programme_coordinator");
const stu = actor("L1", "student");
const qa = actor("Q1", "qa_officer");
const sys = actor("S1", "system_admin");
const H = (c: string) => c.repeat(64);

test("POE-SUB-001: readiness checklist separates blocking from advisory items", () => {
  const facts = {
    unitsTotal: 3,
    unitsWithAnyEvidence: 3,
    requiredCriteriaUnmapped: 0,
    requiredDeclarationsMissing: 0,
    folioSectionsIncomplete: 0,
    qualityWarningsUnreviewed: 0,
    openReturns: 0,
    evidenceStillDraft: 0,
    learnerConfirmedOwnWork: true,
  };
  const ok = call("POE-SUB-001", { facts }, stu);
  assert.deepEqual(
    [ok.ready, ok.blockingCount, ok.advisoryCount, ok.items.length],
    [true, 0, 0, 8],
  );
  const bad = call(
    "POE-SUB-001",
    {
      facts: {
        ...facts,
        unitsWithAnyEvidence: 2,
        requiredCriteriaUnmapped: 4,
        requiredDeclarationsMissing: 1,
        folioSectionsIncomplete: 2,
        openReturns: 1,
        learnerConfirmedOwnWork: false,
        qualityWarningsUnreviewed: 3,
        evidenceStillDraft: 1,
      },
    },
    stu,
  );
  assert.deepEqual([bad.ready, bad.blockingCount, bad.advisoryCount], [false, 6, 2]);
  assert.equal(bad.items.find((i: any) => i.id === "units").detail, "2 of 3 units");
  const adv = call("POE-SUB-001", { facts: { ...facts, qualityWarningsUnreviewed: 2 } }, stu);
  assert.deepEqual([adv.ready, adv.advisoryCount], [true, 1]);
});

test("POE-SUB-003: unmapped criteria split into required/optional and those resting only on inactive evidence", () => {
  const criteria = [
    { id: "c1", code: "C1", required: true },
    { id: "c2", code: "C2", required: true },
    { id: "c3", code: "C3", required: false },
    { id: "c4", code: "C4", required: true },
  ];
  const evidence = [
    { id: "e1", status: "accepted", criterionIds: ["c1"] },
    { id: "e2", status: "draft", criterionIds: ["c2"] },
    { id: "e3", status: "withdrawn", criterionIds: ["c4", "c2"] },
  ];
  assert.deepEqual(call("POE-SUB-003", { criteria, evidence }, stu), {
    unmappedRequired: [],
    unmappedOptional: ["C3"],
    mappedOnlyToInactive: ["C2", "C4"],
    blocking: true,
  });
  assert.deepEqual(
    call("POE-SUB-003", { criteria: [criteria[0], criteria[2]], evidence: [evidence[0]] }, stu),
    { unmappedRequired: [], unmappedOptional: ["C3"], mappedOnlyToInactive: [], blocking: false },
  );
  assert.equal(call("POE-SUB-003", { criteria: [criteria[0]], evidence: [] }, stu).blocking, true);
});

test("POE-SUB-004: folio sections are incomplete for too few live items, draft-only content or a missing introduction", () => {
  const s = (id: string, o: any = {}) => ({
    id,
    title: "Section " + id,
    required: true,
    minItems: 1,
    items: [],
    ...o,
  });
  const r = call(
    "POE-SUB-004",
    {
      sections: [
        s("s1", {
          minItems: 2,
          items: [
            { id: "a", status: "accepted" },
            { id: "b", status: "submitted" },
          ],
        }),
        s("s2", { items: [{ id: "c", status: "draft" }] }),
        s("s3", { required: false, minItems: 0 }),
        s("s4", {
          required: false,
          requiresIntroduction: true,
          introduction: "short",
          items: [{ id: "d", status: "accepted" }],
        }),
        s("s5"),
      ],
    },
    stu,
  );
  assert.deepEqual(
    r.incomplete.map((i: any) => [i.id, i.reasons.length]),
    [
      ["s2", 2],
      ["s4", 1],
      ["s5", 1],
    ],
  );
  assert.deepEqual(
    [r.completeCount, r.blocking, r.incomplete[1].reasons[0]],
    [2, true, "introduction is missing or too short"],
  );
  assert.equal(
    call(
      "POE-SUB-004",
      {
        sections: [
          s("s4", {
            required: false,
            requiresIntroduction: true,
            introduction: "short",
            items: [{ id: "d", status: "accepted" }],
          }),
        ],
      },
      stu,
    ).blocking,
    false,
  );
});

test("POE-SUB-005: required declarations depend on context; missing, wrong-signer and stale signatures all block", () => {
  const rules = [
    { key: "own_work", label: "Own work", applies: "always" },
    { key: "employer", label: "Employer", applies: "workplace" },
    { key: "rpl", label: "RPL", applies: "rpl" },
    { key: "ai", label: "AI use", applies: "ai_used" },
    { key: "third", label: "Third party", applies: "third_party" },
  ];
  const context = {
    learnerId: "L1",
    hasWorkplaceEvidence: true,
    isRpl: false,
    aiUsed: true,
    hasThirdPartyEvidence: false,
  };
  const r = call(
    "POE-SUB-005",
    {
      rules,
      context,
      lastEditAt: "2026-10-10T00:00:00Z",
      signed: [
        { key: "own_work", signedBy: "L1", signedAt: "2026-10-01T00:00:00Z" },
        { key: "employer", signedBy: "L9", signedAt: "2026-10-11T00:00:00Z" },
      ],
    },
    stu,
  );
  assert.deepEqual(
    [r.required, r.missing, r.signedByWrongPerson, r.signedBeforePortfolioLastEdit, r.blocking],
    [["own_work", "employer", "ai"], ["ai"], ["employer"], ["own_work"], true],
  );
  const clean = call(
    "POE-SUB-005",
    {
      rules,
      context,
      lastEditAt: "2026-10-10T00:00:00Z",
      signed: ["own_work", "employer", "ai"].map((key) => ({
        key,
        signedBy: "L1",
        signedAt: "2026-10-12T00:00:00Z",
      })),
    },
    stu,
  );
  assert.equal(clean.blocking, false);
});

test("POE-SUB-006: unreviewed high-severity warnings and reviews without a resolution block; others are advisory", () => {
  const w = (id: string, severity: string, o: any = {}) => ({
    id,
    evidenceId: "E",
    severity,
    message: "m",
    ...o,
  });
  const r = call(
    "POE-SUB-006",
    {
      warnings: [
        w("w1", "high"),
        w("w2", "warning"),
        w("w3", "high", { reviewedBy: "A1" }),
        w("w4", "info", { reviewedBy: "A1", resolution: "fixed" }),
      ],
    },
    stu,
  );
  assert.deepEqual(
    [r.unreviewed, r.reviewedWithoutResolution, r.blocking, r.advisory, r.blocks],
    [["w1", "w2"], ["w3"], ["w1"], ["w2"], true],
  );
  assert.equal(
    call("POE-SUB-006", { warnings: [w("w2", "warning"), w("w5", "info")] }, stu).blocks,
    false,
  );
});

const snapItems = () => [
  {
    evidenceId: "E1",
    folioRef: "F002",
    sha256: H("a"),
    status: "accepted",
    criterionIds: ["c2", "c1"],
    version: 1,
  },
  {
    evidenceId: "E2",
    folioRef: "F001",
    sha256: H("b"),
    status: "submitted",
    criterionIds: ["c1"],
    version: 1,
  },
  {
    evidenceId: "E3",
    folioRef: "F003",
    sha256: H("c"),
    status: "draft",
    criterionIds: [],
    version: 1,
  },
];

test("POE-SUB-007: snapshots hold live items in folio order with an order-independent content hash", () => {
  const r = call(
    "POE-SUB-007",
    { portfolioId: "P", previousVersionNo: 1, items: snapItems(), declarationKeys: ["b", "a"] },
    stu,
  );
  assert.deepEqual(
    [
      r.snapshot.versionNo,
      r.snapshot.items.map((i: any) => i.evidenceId),
      r.snapshot.items[1].criterionIds,
      r.snapshot.declarations,
      r.excludedDrafts,
    ],
    [2, ["E2", "E1"], ["c1", "c2"], ["a", "b"], ["E3"]],
  );
  assert.match(r.snapshot.contentSha256, /^[a-f0-9]{64}$/);
  assert.equal(
    call(
      "POE-SUB-007",
      {
        portfolioId: "P",
        previousVersionNo: 1,
        items: [...snapItems()].reverse(),
        declarationKeys: ["a", "b"],
      },
      stu,
    ).snapshot.contentSha256,
    r.snapshot.contentSha256,
  );
  assert.notEqual(
    call(
      "POE-SUB-007",
      { portfolioId: "P", previousVersionNo: 1, items: snapItems(), declarationKeys: ["a"] },
      stu,
    ).snapshot.contentSha256,
    r.snapshot.contentSha256,
  );
  throws(
    () =>
      call(
        "POE-SUB-007",
        { portfolioId: "P", previousVersionNo: 0, items: [snapItems()[2]], declarationKeys: [] },
        stu,
      ),
    /at least one live/,
  );
  throws(
    () =>
      call(
        "POE-SUB-007",
        {
          portfolioId: "P",
          previousVersionNo: 0,
          items: [{ ...snapItems()[0], sha256: "x" }],
          declarationKeys: [],
        },
        stu,
      ),
    /SHA-256/,
  );
});

test("POE-SUB-008: a frozen snapshot exposes silent edits: added, removed, altered, re-mapped, reordered or changed declarations", () => {
  const snap = call(
    "POE-SUB-007",
    { portfolioId: "P", previousVersionNo: 0, items: snapItems(), declarationKeys: ["a"] },
    stu,
  ).snapshot;
  const frozen = {
    items: snap.items,
    contentSha256: snap.contentSha256,
    portfolioId: "P",
    declarations: snap.declarations,
  };
  const cur = () => snap.items.map((i: any) => ({ ...i }));
  assert.deepEqual(
    call("POE-SUB-008", { frozen, current: cur(), currentDeclarations: ["a"] }, qa),
    {
      intact: true,
      added: [],
      removed: [],
      modified: [],
      remapped: [],
      reordered: false,
      hashMatches: true,
    },
  );
  const mod = cur();
  mod.find((i: any) => i.evidenceId === "E1").sha256 = H("z");
  const m = call("POE-SUB-008", { frozen, current: mod, currentDeclarations: ["a"] }, qa);
  assert.deepEqual([m.intact, m.modified, m.hashMatches], [false, ["E1"], false]);
  assert.deepEqual(
    call(
      "POE-SUB-008",
      {
        frozen,
        current: [
          ...cur(),
          { evidenceId: "E9", folioRef: "F009", sha256: H("d"), criterionIds: [] },
        ],
        currentDeclarations: ["a"],
      },
      qa,
    ).added,
    ["E9"],
  );
  assert.deepEqual(
    call(
      "POE-SUB-008",
      {
        frozen,
        current: cur().filter((i: any) => i.evidenceId !== "E2"),
        currentDeclarations: ["a"],
      },
      qa,
    ).removed,
    ["E2"],
  );
  const rem = cur();
  rem.find((i: any) => i.evidenceId === "E1").criterionIds = ["c9"];
  assert.deepEqual(
    call("POE-SUB-008", { frozen, current: rem, currentDeclarations: ["a"] }, qa).remapped,
    ["E1"],
  );
  const swap = cur();
  swap.find((i: any) => i.evidenceId === "E1").folioRef = "F001";
  swap.find((i: any) => i.evidenceId === "E2").folioRef = "F002";
  assert.equal(
    call("POE-SUB-008", { frozen, current: swap, currentDeclarations: ["a"] }, qa).reordered,
    true,
  );
  assert.equal(
    call("POE-SUB-008", { frozen, current: cur(), currentDeclarations: ["a", "b"] }, qa).intact,
    false,
  );
});

test("POE-SUB-009: only the owning learner submits an active portfolio; server time is recorded and client skew noted", () => {
  const base = {
    portfolio: { id: "P", learnerId: "L1", state: "active", versionNo: 2 },
    declarationAccepted: true,
  };
  const r = call("POE-SUB-009", { ...base, clientTimeIso: "2026-10-22T09:30:00Z" }, stu);
  assert.deepEqual(
    [
      r.record.versionNo,
      r.record.submittedAt,
      r.record.nextState,
      r.clientClockSkewMin,
      r.warnings.length,
    ],
    [3, "2026-10-22T09:00:00.000Z", "submitted", 30, 1],
  );
  assert.deepEqual(
    [
      call("POE-SUB-009", { ...base, clientTimeIso: "2026-10-22T09:02:00Z" }, stu).warnings,
      call("POE-SUB-009", { ...base, clientTimeIso: "x" }, stu).clientClockSkewMin,
    ],
    [[], null],
  );
  throws(() => call("POE-SUB-009", base, actor("L2", "student")), /portfolio owner/);
  throws(
    () => call("POE-SUB-009", { ...base, portfolio: { ...base.portfolio, state: "draft" } }, stu),
    /cannot be submitted/,
  );
  throws(
    () => call("POE-SUB-009", { ...base, declarationAccepted: false }, stu),
    /accept the submission declaration/,
  );
});

test("POE-SUB-013: additional-evidence requests need review state, known criteria, notice and a cap on open requests", () => {
  const base = {
    portfolioState: "under_review",
    portfolioCriterionIds: ["c1", "c2"],
    request: {
      criterionIds: ["c1", "c1"],
      description: "Please add a photo showing the isolator labelled",
      dueOn: "2026-11-05",
    },
    openRequests: 0,
    maxOpenRequests: 3,
  };
  const r = call("POE-SUB-013", base, asr);
  assert.deepEqual(
    [r.record.criterionIds, r.record.nextState, r.record.requestedBy, r.warnings],
    [["c1"], "returned", "A1", []],
  );
  assert.equal(
    call("POE-SUB-013", { ...base, request: { ...base.request, dueOn: "2026-12-31" } }, asr)
      .warnings.length,
    1,
  );
  throws(() => call("POE-SUB-013", { ...base, portfolioState: "active" }, asr), /under review/);
  throws(
    () => call("POE-SUB-013", { ...base, request: { ...base.request, criterionIds: ["zz"] } }, asr),
    /not in this portfolio/,
  );
  throws(
    () => call("POE-SUB-013", { ...base, request: { ...base.request, description: "more" } }, asr),
    /say what is needed/,
  );
  throws(
    () => call("POE-SUB-013", { ...base, request: { ...base.request, dueOn: "2026-10-23" } }, asr),
    /days' notice/,
  );
  throws(() => call("POE-SUB-013", { ...base, openRequests: 3 }, asr), /limit is 3/);
});

test("POE-SUB-016: submitted versions must be gapless, ordered, unique in content and complete; diffs show what changed", () => {
  const v = (versionNo: number, h: string, evidenceIds: string[], day = versionNo) => ({
    versionNo,
    submittedAt: `2026-10-0${day}T00:00:00Z`,
    contentSha256: H(h),
    evidenceIds,
  });
  const r = call(
    "POE-SUB-016",
    {
      versions: [v(2, "b", ["e1", "e3"]), v(1, "a", ["e1", "e2"]), v(3, "c", ["e1", "e3"])],
      expectedCount: 3,
    },
    qa,
  );
  assert.deepEqual(
    [r.complete, r.latest, r.diffs],
    [
      true,
      3,
      [
        { from: 1, to: 2, added: ["e3"], removed: ["e2"], identical: false },
        { from: 2, to: 3, added: [], removed: [], identical: false },
      ],
    ],
  );
  assert.match(
    call("POE-SUB-016", { versions: [v(1, "a", []), v(2, "b", [])], expectedCount: 4 }, qa)
      .problems[0],
    /may have been deleted/,
  );
  assert.match(
    call("POE-SUB-016", { versions: [v(1, "a", []), v(3, "b", [])] }, qa).problems[0],
    /not gapless: expected 2, found 3/,
  );
  assert.match(
    call("POE-SUB-016", { versions: [v(1, "a", []), v(2, "b", []), v(3, "a", [])] }, qa)
      .problems[0],
    /identical content to version 1/,
  );
  assert.match(
    call("POE-SUB-016", { versions: [v(1, "a", [], 5), v(2, "b", [], 2)] }, qa).problems[0],
    /dated before version 1/,
  );
  assert.match(
    call("POE-SUB-016", { versions: [{ ...v(1, "a", []), contentSha256: "x" }] }, qa).problems[0],
    /no valid content hash/,
  );
  assert.equal(call("POE-SUB-016", { versions: [] }, qa).latest, null);
});

test("POE-SUB-020: outcome notices are plain, never leak rationale, and state appeal rights only for adverse outcomes", () => {
  const n = (o: any = {}) => ({
    portfolioId: "P1",
    learnerName: "Grace",
    outcome: "competent",
    unitTitles: ["Unit A"],
    nextStepsUrl: "/portfolio/P1",
    provisional: false,
    ...o,
  });
  const c = call("POE-SUB-020", { learnerId: "L1", notice: n() }, asr);
  assert.deepEqual(
    [c.to, c.subject, c.includesAppealInfo, c.dedupeKey.length],
    ["L1", "Portfolio P1: outcome", false, 24],
  );
  assert.match(c.body, /has been assessed as competent for: Unit A/);
  const ny = call(
    "POE-SUB-020",
    {
      learnerId: "L1",
      notice: n({
        outcome: "not_yet_competent",
        appealDeadline: "2026-11-05T00:00:00Z",
        feedbackSummary: " Add labels. ",
        provisional: true,
      }),
    },
    asr,
  );
  assert.ok(
    ny.includesAppealInfo &&
      /by 2026-11-05/.test(ny.body) &&
      /provisional/.test(ny.body) &&
      /Feedback summary: Add labels\./.test(ny.body),
  );
  assert.equal(ny.subject, "Portfolio P1: outcome and next steps");
  assert.equal(
    call(
      "POE-SUB-020",
      { learnerId: "L1", notice: n({ outcome: "returned_for_more_evidence" }) },
      asr,
    ).includesAppealInfo,
    false,
  );
  assert.notEqual(
    call("POE-SUB-020", { learnerId: "L1", notice: n({ provisional: true }) }, asr).dedupeKey,
    c.dedupeKey,
  );
  throws(
    () =>
      call("POE-SUB-020", { learnerId: "L1", notice: n({ outcome: "not_yet_competent" }) }, asr),
    /appeal deadline/,
  );
  throws(
    () => call("POE-SUB-020", { learnerId: "L1", notice: n({ unitTitles: [] }) }, asr),
    /at least one unit/,
  );
  throws(
    () =>
      call(
        "POE-SUB-020",
        { learnerId: "L1", notice: n({ nextStepsUrl: "javascript:alert(1)" }) },
        asr,
      ),
    /must be a link/,
  );
});

test("POE-SUB-021: resubmission notices go to the assessor, or to the coordinator when none/conflicted", () => {
  const base = {
    portfolioId: "P1",
    versionNo: 3,
    previousVersionNo: 2,
    added: ["e5"],
    removed: [],
    returnedItemsCorrected: ["e2"],
    currentAssessorId: "A1",
    assessorConflicted: false,
    coordinatorId: "C1",
  };
  const r = call("POE-SUB-021", base, sys);
  assert.deepEqual(
    [r.to, r.reassigned, r.priority, r.subject, r.dedupeKey.length],
    ["A1", false, "high", "Resubmission: P1 v3", 24],
  );
  assert.deepEqual(
    [
      call("POE-SUB-021", { ...base, currentAssessorId: null }, sys).to,
      call("POE-SUB-021", { ...base, assessorConflicted: true }, sys).reassigned,
    ],
    ["C1", true],
  );
  const none = call("POE-SUB-021", { ...base, added: [], returnedItemsCorrected: [] }, sys);
  assert.deepEqual([none.priority, /No evidence changed/.test(none.body)], ["normal", true]);
  assert.equal(call("POE-SUB-021", base, sys).dedupeKey, r.dedupeKey);
  throws(() => call("POE-SUB-021", { ...base, versionNo: 2 }, sys), /higher version/);
});

test("POE-SUB-023: final readiness review clears only when blockers are fixed or validly waived by another person", () => {
  const blockers = [
    { id: "b1", description: "Photo missing" },
    { id: "b2", description: "Declaration" },
  ];
  const base = {
    blockers,
    waivers: [
      { blockerId: "b1", reason: "Evidence held by employer, due on Friday", approvedBy: "Q1" },
      { blockerId: "b2", reason: "short", approvedBy: "Q1" },
    ],
    reviewerId: "C1",
    learnerId: "L1",
    checklistConfirmed: true,
  };
  const r = call("POE-SUB-023", base, co);
  assert.deepEqual(
    [r.cleared, r.waived, r.unresolved, r.record.decision],
    [false, ["b1"], ["b2"], "not_cleared"],
  );
  const ok = call(
    "POE-SUB-023",
    {
      ...base,
      waivers: base.waivers.map((w) => ({ ...w, reason: "Agreed with the employer in writing" })),
    },
    co,
  );
  assert.deepEqual(
    [ok.cleared, ok.record.decision, ok.record.at],
    [true, "cleared_for_submission", "2026-10-22T09:00:00.000Z"],
  );
  assert.match(
    call(
      "POE-SUB-023",
      {
        ...base,
        checklistConfirmed: false,
        waivers: ok.waived.length
          ? base.waivers.map((w) => ({ ...w, reason: "Agreed with the employer in writing" }))
          : [],
      },
      co,
    ).problems[0],
    /not been confirmed/,
  );
  assert.match(
    call("POE-SUB-023", { ...base, waivers: [{ ...base.waivers[0], approvedBy: "C1" }] }, co)
      .problems[0],
    /cannot approve their own waiver/,
  );
  assert.match(
    call(
      "POE-SUB-023",
      { ...base, waivers: [{ blockerId: "zz", reason: "x".repeat(30), approvedBy: "Q1" }] },
      co,
    ).problems[0],
    /unknown blocker/,
  );
  throws(
    () => call("POE-SUB-023", base, actor("C2", "programme_coordinator")),
    /recorded by the reviewer/,
  );
  throws(() => call("POE-SUB-023", { ...base, learnerId: "C1" }, co), /own portfolio/);
});

test("POE-DEC-001: an outcome vocabulary needs unique valid values, competent and not-yet outcomes, a source and valid mappings", () => {
  const v = (o: any = {}) => ({
    bodyId: "B",
    version: "3",
    effectiveFrom: "2026-01-01",
    sourceReference: "Scheme doc v3",
    outcomes: [
      { value: "competent", label: "Competent", competent: true, gradebookCode: "C" },
      {
        value: "not_yet_competent",
        label: "Not yet competent",
        competent: false,
        gradebookCode: "NYC",
      },
    ],
    ...o,
  });
  assert.deepEqual(
    call("POE-DEC-001", { vocabulary: v(), asOf: "2026-10-22", gradebookCodes: ["C", "NYC"] }, qa),
    {
      valid: true,
      problems: [],
      competentValues: ["competent"],
      notYetValues: ["not_yet_competent"],
      inForce: true,
    },
  );
  const bad = call(
    "POE-DEC-001",
    {
      vocabulary: v({
        sourceReference: undefined,
        outcomes: [
          { value: "Bad Value", label: "", competent: false, gradebookCode: "Z" },
          { value: "Bad Value", label: "X", competent: false },
        ],
      }),
      asOf: "2026-10-22",
      gradebookCodes: ["C"],
    },
    qa,
  );
  assert.equal(bad.problems.length, 7);
  assert.equal(
    call("POE-DEC-001", { vocabulary: v({ effectiveTo: "2025-12-31" }), asOf: "2026-10-22" }, qa)
      .inForce,
    false,
  );
  assert.match(
    call("POE-DEC-001", { vocabulary: v({ effectiveTo: "2025-12-31" }), asOf: "2026-10-22" }, qa)
      .problems[0],
    /before effective-from/,
  );
});

test("POE-DEC-002: derived outcome follows required criteria; undecided means pending and the result is a recommendation", () => {
  const r = (criterionId: string, required: boolean, met: boolean | null) => ({
    criterionId,
    required,
    met,
  });
  assert.deepEqual(
    call(
      "POE-DEC-002",
      { results: [r("r1", true, true), r("r2", true, true), r("r3", false, false)] },
      asr,
    ),
    {
      outcome: "competent",
      basis: "all required criteria met",
      unmetRequired: [],
      pendingRequired: [],
      derivedForRecommendationOnly: true,
    },
  );
  assert.deepEqual(
    [
      call("POE-DEC-002", { results: [r("r1", true, true), r("r2", true, false)] }, asr).outcome,
      call("POE-DEC-002", { results: [r("r1", true, true), r("r2", true, false)] }, asr)
        .unmetRequired,
    ],
    ["not_yet_competent", ["r2"]],
  );
  assert.equal(
    call("POE-DEC-002", { results: [r("r1", true, true), r("r2", true, null)] }, asr).outcome,
    "pending",
  );
  assert.equal(
    call("POE-DEC-002", { results: [r("r1", true, false), r("r2", true, null)] }, asr).outcome,
    "not_yet_competent",
  );
  assert.equal(
    call(
      "POE-DEC-002",
      { results: [r("r1", true, true), r("o1", false, false)], minOptionalMet: 1 },
      asr,
    ).basis,
    "0 of 1 required optional criteria met",
  );
  assert.equal(
    call("POE-DEC-002", { results: [r("o1", false, true)] }, asr).basis,
    "no required criteria defined",
  );
});

test("POE-DEC-003: extra outcomes only where the scheme authorises them, in force, and with grading criteria evidenced", () => {
  const auth = [
    {
      outcomeValue: "merit",
      authorisedBy: "Scheme board",
      authorisationRef: "SB-12",
      requiresGradingCriteria: true,
      validFrom: "2026-01-01",
      validTo: "2027-01-01",
    },
  ];
  const base = {
    outcomeValue: "merit",
    baseOutcomeValues: ["competent", "not_yet_competent"],
    authorisations: auth,
    gradingCriteriaEvidenced: true,
    asOf: "2026-10-22",
  };
  assert.deepEqual(call("POE-DEC-003", { ...base, outcomeValue: "competent" }, qa), {
    permitted: true,
    reasons: [],
    authorisationRef: null,
  });
  assert.deepEqual(call("POE-DEC-003", base, qa), {
    permitted: true,
    reasons: [],
    authorisationRef: "SB-12",
  });
  assert.match(
    call("POE-DEC-003", { ...base, gradingCriteriaEvidenced: false }, qa).reasons[0],
    /grading criteria/,
  );
  assert.match(
    call("POE-DEC-003", { ...base, outcomeValue: "distinction" }, qa).reasons[0],
    /not authorised by the scheme/,
  );
  assert.match(call("POE-DEC-003", { ...base, asOf: "2027-02-01" }, qa).reasons[0], /expired/);
  assert.match(
    call("POE-DEC-003", { ...base, asOf: "2025-12-01" }, qa).reasons[0],
    /not yet in force/,
  );
});

test("POE-DEC-005: criterion-level decisions, when required, need one evidenced decision per required criterion", () => {
  const criteria = [
    { id: "c1", required: true },
    { id: "c2", required: true },
    { id: "c3", required: false },
  ];
  assert.equal(
    call("POE-DEC-005", { required: false, criteria, decisions: [] }, asr).complete,
    true,
  );
  const d = (criterionId: string, evidenceIds: string[], decidedBy = "A1") => ({
    criterionId,
    outcome: "met",
    evidenceIds,
    decidedBy,
  });
  const r = call(
    "POE-DEC-005",
    { required: true, criteria, decisions: [d("c1", ["e1"]), d("c1", ["e1"]), d("c9", [], "A2")] },
    asr,
  );
  assert.deepEqual(
    [
      r.complete,
      r.missing,
      r.withoutEvidence,
      r.unknownCriteria,
      r.duplicates,
      r.decidedByMultiple,
    ],
    [false, ["c2"], ["c9"], ["c9"], ["c1"], true],
  );
  assert.equal(
    call(
      "POE-DEC-005",
      { required: true, criteria, decisions: [d("c1", ["e1"]), d("c2", ["e2"])] },
      asr,
    ).complete,
    true,
  );
});

test("POE-DEC-006: a unit cannot be competent over unmet or undecided required criteria, nor self-verified", () => {
  const c = (id: string, required: boolean, met: boolean | null) => ({ id, required, met });
  assert.deepEqual(
    call(
      "POE-DEC-006",
      {
        unitId: "U1",
        unitOutcome: "competent",
        criteria: [c("c1", true, true), c("c2", false, false)],
        decidedBy: "A1",
      },
      asr,
    ),
    { consistent: true, problems: [], supportedOutcome: "competent" },
  );
  const unmet = call(
    "POE-DEC-006",
    {
      unitId: "U1",
      unitOutcome: "competent",
      criteria: [c("c1", true, true), c("c2", true, false)],
      decidedBy: "A1",
    },
    asr,
  );
  assert.deepEqual(
    [unmet.consistent, unmet.supportedOutcome, /c2/.test(unmet.problems[0])],
    [false, "not_yet_competent", true],
  );
  assert.equal(
    call(
      "POE-DEC-006",
      { unitId: "U1", unitOutcome: "competent", criteria: [c("c1", true, null)], decidedBy: "A1" },
      asr,
    ).supportedOutcome,
    "pending",
  );
  assert.match(
    call(
      "POE-DEC-006",
      {
        unitId: "U1",
        unitOutcome: "not_yet_competent",
        criteria: [c("c1", true, true)],
        decidedBy: "A1",
      },
      asr,
    ).problems[0],
    /although every required criterion is met/,
  );
  assert.match(
    call(
      "POE-DEC-006",
      {
        unitId: "U1",
        unitOutcome: "competent",
        criteria: [c("c1", true, true)],
        decidedBy: "A1",
        verifiedBy: "A1",
      },
      asr,
    ).problems[0],
    /cannot be verified by the person/,
  );
});

test("POE-DEC-007: each decision must cite existing evidence, accepted for competent outcomes, and mapped to that criterion", () => {
  const evidence = [
    { id: "e1", status: "accepted", criterionIds: ["c1"] },
    { id: "e2", status: "submitted", criterionIds: ["c2"] },
  ];
  const d = (decisionId: string, criterionId: string, outcome: string, evidenceIds: string[]) => ({
    decisionId,
    criterionId,
    outcome,
    evidenceIds,
  });
  const r = call(
    "POE-DEC-007",
    {
      decisions: [
        d("d1", "c1", "competent", ["e1"]),
        d("d2", "c2", "competent", ["e2"]),
        d("d3", "c3", "competent", []),
        d("d4", "c4", "not_yet", ["e2"]),
        d("d5", "c5", "competent", ["zz"]),
      ],
      evidence,
      competentOutcomes: ["competent"],
    },
    asr,
  );
  assert.deepEqual(r.supported, ["d1"]);
  assert.deepEqual(
    r.problems.map((p: any) => p.decisionId + ":" + p.problem.split(" ").slice(0, 3).join(" ")),
    ["d2:evidence e2 is", "d3:no evidence cited", "d4:evidence e2 is", "d5:evidence zz does"],
  );
});

test("POE-DEC-008: rationales must be specific, mention cited evidence and not be copy-pasted between decisions", () => {
  const d1 = {
    decisionId: "d1",
    outcome: "competent",
    rationale:
      "Photo E1 shows the isolator locked off and tagged before work began, meeting criterion one clearly.",
    citedEvidenceIds: ["E1"],
  };
  const d2 = {
    ...d1,
    decisionId: "d2",
    rationale: d1.rationale.replace("E1", "E2"),
    citedEvidenceIds: ["E2"],
  };
  const d3 = {
    decisionId: "d3",
    outcome: "not_yet",
    rationale: "Looks fine to me overall",
    citedEvidenceIds: ["E3"],
  };
  const d4 = {
    decisionId: "d4",
    outcome: "competent",
    rationale:
      "The learner demonstrated the correct sequence during observation and answered every oral question accurately today",
    citedEvidenceIds: [] as string[],
  };
  const r = call("POE-DEC-008", { entries: [d1, d2, d3, d4] }, asr);
  assert.deepEqual([r.nearDuplicates, r.problems.length, r.acceptable], [[["d1", "d2"]], 3, false]);
  assert.deepEqual(
    r.problems.map((p: any) => p.decisionId),
    ["d3", "d3", "d4"],
  );
  assert.equal(call("POE-DEC-008", { entries: [d1] }, asr).acceptable, true);
});

test("POE-DEC-011: corrections are windowed, reasoned, evidenced, approved by someone else and keep the original", () => {
  const base = {
    original: {
      decisionId: "D1",
      outcome: "not_yet",
      decidedBy: "A1",
      decidedAt: "2026-10-10T00:00:00Z",
      status: "final",
    },
    correction: {
      newOutcome: "competent",
      reasonCategory: "clerical_error",
      reason: "The outcome was keyed against the wrong unit by mistake.",
      requestedBy: "C1",
      approvedBy: "Q1",
      supportingRefs: [] as string[],
    },
    windowDays: 30,
    asOf: "2026-10-22",
    validOutcomes: ["competent", "not_yet"],
  };
  const r = call("POE-DEC-011", base, qa);
  assert.deepEqual(
    [
      r.permitted,
      r.record.supersedes,
      r.record.from,
      r.record.to,
      r.record.originalPreserved,
      r.record.at,
    ],
    [true, "D1", "not_yet", "competent", true, "2026-10-22T09:00:00.000Z"],
  );
  assert.match(
    call("POE-DEC-011", { ...base, correction: { ...base.correction, approvedBy: "C1" } }, co)
      .problems[0],
    /different person/,
  );
  assert.match(
    call(
      "POE-DEC-011",
      { ...base, correction: { ...base.correction, approvedBy: "A1" } },
      actor("A1", "qa_officer"),
    ).problems[0],
    /original decision-maker/,
  );
  assert.match(
    call("POE-DEC-011", { ...base, asOf: "2026-12-30" }, qa).problems[0],
    /within 30 days/,
  );
  assert.equal(
    call(
      "POE-DEC-011",
      {
        ...base,
        asOf: "2026-12-30",
        correction: {
          ...base.correction,
          reasonCategory: "appeal_outcome",
          supportingRefs: ["APL-1"],
        },
      },
      qa,
    ).permitted,
    true,
  );
  assert.match(
    call(
      "POE-DEC-011",
      { ...base, correction: { ...base.correction, reasonCategory: "new_evidence" } },
      qa,
    ).problems[0],
    /must cite supporting records/,
  );
  assert.match(
    call("POE-DEC-011", { ...base, original: { ...base.original, status: "corrected" } }, qa)
      .problems[0],
    /already been corrected/,
  );
  assert.match(
    call("POE-DEC-011", { ...base, correction: { ...base.correction, newOutcome: "not_yet" } }, qa)
      .problems[0],
    /does not change the outcome/,
  );
  assert.match(
    call("POE-DEC-011", { ...base, correction: { ...base.correction, approvedBy: undefined } }, co)
      .problems[0],
    /approval is required/,
  );
  throws(() => call("POE-DEC-011", base, co), /as the approver/);
});

test("POE-DEC-015: gradebook stays authoritative when policy says so; PoE never overrides it", () => {
  const b = {
    unitId: "U1",
    policy: "gradebook_authoritative",
    mapping: {} as Record<string, string>,
  };
  assert.deepEqual(
    [
      call("POE-DEC-015", { ...b, poeOutcome: "competent", gradebookOutcome: "competent" }, qa)
        .status,
      call(
        "POE-DEC-015",
        { ...b, mapping: { competent: "C" }, poeOutcome: "competent", gradebookOutcome: "C" },
        qa,
      ).status,
    ],
    ["in_agreement", "in_agreement"],
  );
  const d = call(
    "POE-DEC-015",
    { ...b, poeOutcome: "competent", gradebookOutcome: "not_yet_competent" },
    qa,
  );
  assert.deepEqual(
    [d.status, d.authoritativeOutcome, d.action],
    ["differs", "not_yet_competent", "update_poe_view"],
  );
  const p = call(
    "POE-DEC-015",
    {
      ...b,
      policy: "poe_authoritative",
      poeOutcome: "competent",
      gradebookOutcome: "not_yet_competent",
    },
    qa,
  );
  assert.deepEqual([p.authoritativeOutcome, p.action], ["competent", "review"]);
  assert.deepEqual(
    [
      call("POE-DEC-015", { ...b, poeOutcome: "competent", gradebookOutcome: null }, qa)
        .authoritativeOutcome,
      call(
        "POE-DEC-015",
        { ...b, policy: "poe_authoritative", poeOutcome: "competent", gradebookOutcome: null },
        qa,
      ).authoritativeOutcome,
    ],
    [null, "competent"],
  );
  assert.deepEqual(
    [
      call("POE-DEC-015", { ...b, poeOutcome: null, gradebookOutcome: "C" }, qa).action,
      call("POE-DEC-015", { ...b, poeOutcome: null, gradebookOutcome: null }, qa).status,
    ],
    ["update_poe_view", "both_missing"],
  );
});

test("POE-DEC-018: result records are scanned for missing, duplicate, orphan, empty and post-verification decisions", () => {
  const r = (
    decisionId: string,
    unitId: string,
    status: string,
    decidedAt: string,
    outcome = "competent",
  ) => ({ decisionId, unitId, outcome, status, decidedAt });
  const out = call(
    "POE-DEC-018",
    {
      portfolioUnitIds: ["U1", "U2", "U3"],
      verifiedAt: "2026-10-15T00:00:00Z",
      results: [
        r("r1", "U1", "final", "2026-10-01"),
        r("r2", "U1", "final", "2026-10-20"),
        r("r3", "U2", "recommended", "2026-10-02"),
        r("r4", "U9", "final", "2026-10-03"),
        r("r5", "U3", "final", "2026-10-04", ""),
      ],
    },
    qa,
  );
  assert.deepEqual(
    out.problems.map((p: any) => [p.kind, p.unitId]),
    [
      ["missing_unit", "U2"],
      ["duplicate_final", "U1"],
      ["orphan_unit", "U9"],
      ["missing_outcome", "U3"],
      ["final_after_verified", "U1"],
    ],
  );
  assert.deepEqual([out.unitsWithFinal, out.consistent], [["U1", "U3", "U9"], false]);
  assert.equal(
    call(
      "POE-DEC-018",
      { portfolioUnitIds: ["U1"], results: [r("r1", "U1", "final", "2026-10-01")] },
      qa,
    ).consistent,
    true,
  );
  assert.equal(
    call(
      "POE-DEC-018",
      { portfolioUnitIds: ["U1"], results: [r("r1", "U1", "corrected", "2026-10-01")] },
      qa,
    ).consistent,
    true,
  );
});

test("POE-APPEAL-001: eligibility needs the learner's own final adverse decision, valid grounds, time left and no prior appeal", () => {
  const base = {
    learnerId: "L1",
    decision: {
      id: "D",
      learnerId: "L1",
      status: "final",
      outcomeNotifiedAt: "2026-10-15T00:00:00Z",
      adverse: true,
    },
    grounds: ["procedural_error"],
    allowedGrounds: ["procedural_error", "bias"],
    windowDays: 14,
    priorAppealsOnDecision: 0,
    informalResolutionTried: true,
    requireInformalFirst: false,
    asOf: "2026-10-22",
  };
  assert.deepEqual(call("POE-APPEAL-001", base, stu), {
    eligible: true,
    reasons: [],
    deadline: "2026-10-29",
    daysLeft: 7,
  });
  const late = call("POE-APPEAL-001", { ...base, asOf: "2026-11-05" }, stu);
  assert.deepEqual(
    [late.eligible, late.daysLeft, /closed 7 day\(s\) ago/.test(late.reasons[0])],
    [false, -7, true],
  );
  const bad = call(
    "POE-APPEAL-001",
    {
      ...base,
      decision: { ...base.decision, status: "recommended", adverse: false },
      grounds: [],
      priorAppealsOnDecision: 1,
      requireInformalFirst: true,
      informalResolutionTried: false,
    },
    stu,
  );
  assert.equal(bad.reasons.length, 5);
  assert.match(
    call("POE-APPEAL-001", { ...base, grounds: ["unfair"] }, stu).reasons[0],
    /not a recognised ground/,
  );
  throws(() => call("POE-APPEAL-001", base, actor("L2", "student")), /own decisions/);
});

test("POE-APPEAL-003: appeal attachments are screened for name, type, size, hash, purpose and limits", () => {
  const a = (name: string, o: any = {}) => ({
    name,
    mime: "application/pdf",
    sizeBytes: 1000,
    sha256: H("a"),
    describes: "Timetable showing the clash",
    ...o,
  });
  const lim = {
    allowedMimes: ["application/pdf", "image/png"],
    maxFileBytes: 5000,
    maxTotalBytes: 8000,
    maxFiles: 2,
  };
  const r = call(
    "POE-APPEAL-003",
    {
      attachments: [
        a("timetable.pdf"),
        a("photo.png", { mime: "image/png", sizeBytes: 4000, sha256: H("b") }),
        a("big.pdf", { sizeBytes: 6000, sha256: H("c") }),
      ],
      ...lim,
    },
    stu,
  );
  assert.deepEqual(
    [r.accepted, r.totalBytes, r.withinLimits],
    [["timetable.pdf", "photo.png"], 5000, false],
  );
  assert.match(r.rejected[0].reason, /size 6000 is outside.*more than 2 files.*total size limit/);
  const one = (x: any) =>
    call("POE-APPEAL-003", { attachments: [x], ...lim }, stu).rejected[0]?.reason;
  assert.match(one(a("../evil.pdf")), /unsafe file name/);
  assert.match(one(a("x.exe", { mime: "application/x-msdownload" })), /not allowed/);
  assert.match(one(a("a.pdf", { sha256: "bad" })), /missing SHA-256/);
  assert.match(one(a("a.pdf", { describes: "x" })), /say what the document shows/);
  assert.match(
    call("POE-APPEAL-003", { attachments: [a("a.pdf"), a("b.pdf")], ...lim }, stu).rejected[0]
      .reason,
    /duplicate/,
  );
  assert.equal(one(a("ok.pdf")), undefined);
});

test("POE-APPEAL-005: acknowledgement gets a stable reference and is judged against a working-day deadline", () => {
  const ack = (o: any = {}) => ({
    appealId: "AP1",
    learnerId: "L1",
    receivedAt: "2026-10-19",
    slaWorkingDays: 2,
    ...o,
  });
  const pending = call("POE-APPEAL-005", { ack: ack({ slaWorkingDays: 5 }) }, sys);
  assert.deepEqual(
    [pending.ackDueBy, pending.status, /^APL-2026-[0-9A-F]{6}$/.test(pending.referenceNo)],
    ["2026-10-26", "pending", true],
  );
  assert.equal(call("POE-APPEAL-005", { ack: ack() }, sys).status, "overdue");
  assert.deepEqual(call("POE-APPEAL-005", { ack: ack({ ackSentAt: "2026-10-21" }) }, sys), {
    referenceNo: pending.referenceNo,
    ackDueBy: "2026-10-21",
    status: "sent_on_time",
    workingDaysTaken: 2,
  });
  assert.deepEqual(
    [
      call("POE-APPEAL-005", { ack: ack({ ackSentAt: "2026-10-23" }) }, sys).status,
      call("POE-APPEAL-005", { ack: ack({ ackSentAt: "2026-10-23" }) }, sys).workingDaysTaken,
    ],
    ["sent_late", 4],
  );
  assert.equal(
    call("POE-APPEAL-005", { ack: ack({ holidays: ["2026-10-20"] }) }, sys).ackDueBy,
    "2026-10-22",
  );
  throws(
    () => call("POE-APPEAL-005", { ack: ack({ slaWorkingDays: 0 }) }, sys),
    /at least one working day/,
  );
});

test("POE-APPEAL-006: appeal reviewers must be independent, qualified, conflict-free and have capacity", () => {
  const r = (id: string, o: any = {}) => ({
    id,
    active: true,
    qualified: true,
    open: 2,
    capacity: 4,
    declaredConflictLearnerIds: [],
    ...o,
  });
  const reviewers = [
    r("r1"),
    r("r2", { active: false }),
    r("r3", { qualified: false }),
    r("r4", { declaredConflictLearnerIds: ["L1"] }),
    r("r5", { employerId: "E1" }),
    r("r6", { open: 4 }),
    r("r7"),
    r("r8", { open: 1 }),
  ];
  const out = call(
    "POE-APPEAL-006",
    {
      learnerId: "L1",
      involvedPersonIds: ["r1"],
      involvedEmployerIds: ["E1"],
      reviewers,
      panelSize: 2,
    },
    co,
  );
  assert.deepEqual([out.assigned, out.shortfall, out.rejected.length], [["r8", "r7"], 0, 6]);
  assert.deepEqual(
    out.rejected.map((x: any) => x.why),
    [
      "was involved in the decision or is the learner",
      "not active",
      "not qualified to review appeals",
      "has declared a conflict with this learner",
      "works for an organisation involved in the decision",
      "at capacity",
    ],
  );
  assert.equal(
    call(
      "POE-APPEAL-006",
      {
        learnerId: "L1",
        involvedPersonIds: ["r1"],
        involvedEmployerIds: ["E1"],
        reviewers,
        panelSize: 3,
      },
      co,
    ).shortfall,
    1,
  );
  throws(
    () =>
      call(
        "POE-APPEAL-006",
        { learnerId: "L1", involvedPersonIds: [], reviewers, panelSize: 0 },
        co,
      ),
    /1 to 5/,
  );
  throws(
    () =>
      call(
        "POE-APPEAL-006",
        { learnerId: "L1", involvedPersonIds: [], reviewers, panelSize: 6 },
        co,
      ),
    /1 to 5/,
  );
});

test("POE-APPEAL-008: findings must address every ground raised with reasoning and records; overall result follows the parts", () => {
  const f = (ground: string, finding: string, o: any = {}) => ({
    ground,
    finding,
    reasoning: "The marking sheet shows the criteria were applied consistently.",
    evidenceRefs: ["R1"],
    ...o,
  });
  const base = {
    groundsRaised: ["bias", "procedural_error"],
    investigatorId: "Q1",
    originalAssessorId: "A1",
  };
  assert.deepEqual(
    [
      call(
        "POE-APPEAL-008",
        { ...base, findings: [f("bias", "not_upheld"), f("procedural_error", "upheld")] },
        qa,
      ).overall,
      call(
        "POE-APPEAL-008",
        { ...base, findings: [f("bias", "not_upheld"), f("procedural_error", "not_upheld")] },
        qa,
      ).overall,
      call(
        "POE-APPEAL-008",
        { ...base, findings: [f("bias", "upheld"), f("procedural_error", "upheld")] },
        qa,
      ).overall,
    ],
    ["partly_upheld", "not_upheld", "upheld"],
  );
  const inc = call("POE-APPEAL-008", { ...base, findings: [f("bias", "upheld")] }, qa);
  assert.deepEqual(
    [inc.complete, inc.overall, inc.groundsUnaddressed],
    [false, "incomplete", ["procedural_error"]],
  );
  const bad = call(
    "POE-APPEAL-008",
    {
      ...base,
      findings: [
        f("unraised", "upheld"),
        f("bias", "upheld", { reasoning: "short", evidenceRefs: [] }),
        f("bias", "upheld"),
        f("procedural_error", "upheld"),
      ],
    },
    qa,
  );
  assert.equal(bad.problems.length, 4);
  throws(
    () => call("POE-APPEAL-008", { ...base, findings: [] }, actor("Q2", "qa_officer")),
    /recorded by the investigator/,
  );
  throws(
    () =>
      call(
        "POE-APPEAL-008",
        { ...base, investigatorId: "A1", findings: [] },
        actor("A1", "qa_officer"),
      ),
    /cannot investigate their own/,
  );
});

test("POE-APPEAL-010: a reassessment recommendation needs an upheld ground, an independent qualified reassessor, a scope and a future date", () => {
  const rec = {
    scope: { unitIds: ["U1"], criterionIds: [] as string[] },
    method: "new_observation",
    assessorId: "A5",
    dueOn: "2026-11-10",
    rationale: "Ground upheld: observation was not carried out as specified.",
  };
  const base = {
    overallFinding: "partly_upheld",
    recommendation: rec,
    originalAssessorId: "A1",
    verifierId: "V1",
    asOf: "2026-10-22",
    qualifiedAssessorIds: ["A5"],
  };
  assert.deepEqual(call("POE-APPEAL-010", base, qa), {
    valid: true,
    problems: [],
    changesOutcomeItself: false,
    requiresDecisionBy: "appeal_panel_chair",
  });
  const bad = call(
    "POE-APPEAL-010",
    {
      ...base,
      recommendation: {
        ...rec,
        assessorId: "A1",
        scope: { unitIds: [], criterionIds: [] },
        dueOn: "2026-10-01",
        rationale: "short",
      },
    },
    qa,
  );
  assert.equal(bad.problems.length, 5);
  assert.match(
    call(
      "POE-APPEAL-010",
      { ...base, recommendation: { ...rec, assessorId: "V1" }, qualifiedAssessorIds: ["V1"] },
      qa,
    ).problems[0],
    /not be the verifier/,
  );
  throws(
    () => call("POE-APPEAL-010", { ...base, overallFinding: "not_upheld" }, qa),
    /only when a ground was upheld/,
  );
});

test("POE-APPEAL-011: outcome letters state the result, reassessment date or next level of review", () => {
  const n = (o: any = {}) => ({
    appealRef: "APL-2026-ABC123",
    learnerName: "Grace",
    overall: "upheld",
    summary: "The panel found the observation was not completed as specified.",
    reassessmentDueOn: "2026-11-10T00:00:00Z",
    ...o,
  });
  const up = call("POE-APPEAL-011", { learnerId: "L1", notice: n() }, co);
  assert.ok(/has been upheld\./.test(up.body) && /reassessment is due on 2026-11-10/.test(up.body));
  assert.deepEqual([up.statesFurtherRights, up.dedupeKey.length], [false, 24]);
  const no = call(
    "POE-APPEAL-011",
    {
      learnerId: "L1",
      notice: n({
        overall: "not_upheld",
        reassessmentDueOn: undefined,
        furtherReviewBody: "the Registrar",
        furtherReviewDeadline: "2026-11-20T00:00:00Z",
      }),
    },
    co,
  );
  assert.ok(
    no.statesFurtherRights &&
      /review the process by 2026-11-20/.test(no.body) &&
      /not upheld/.test(no.body),
  );
  assert.match(
    call("POE-APPEAL-011", { learnerId: "L1", notice: n({ overall: "partly_upheld" }) }, co).body,
    /partly upheld/,
  );
  throws(
    () =>
      call("POE-APPEAL-011", { learnerId: "L1", notice: n({ reassessmentDueOn: undefined }) }, co),
    /reassessment date/,
  );
  throws(
    () =>
      call(
        "POE-APPEAL-011",
        { learnerId: "L1", notice: n({ overall: "not_upheld", reassessmentDueOn: undefined }) },
        co,
      ),
    /further review/,
  );
  throws(
    () => call("POE-APPEAL-011", { learnerId: "L1", notice: n({ summary: "short" }) }, co),
    /summary/,
  );
});

test("POE-APPEAL-012: the appeal file keeps the sealed original decision, ordered events and unique hashed documents", () => {
  const o = { id: "D1", outcome: "not_yet", decidedBy: "A1", decidedAt: "2026-10-10T00:00:00Z" };
  const file = (x: any = {}) => ({
    appealId: "AP1",
    originalDecision: { ...o, sealedSha256: sha256Hex(canonicalJson(o)) },
    documents: [{ name: "a.pdf", sha256: H("a"), addedAt: "2026-10-16" }],
    events: [
      { at: "2026-10-16T00:00:00Z", kind: "received", by: "C1" },
      { at: "2026-10-17T00:00:00Z", kind: "acknowledged", by: "C1" },
    ],
    currentDecisionRecord: { ...o },
    ...x,
  });
  const ok = call("POE-APPEAL-012", { file: file() }, qa);
  assert.deepEqual(
    [ok.intact, ok.originalPreserved, ok.problems, ok.fileSha256.length],
    [true, true, [], 64],
  );
  const tampered = file();
  tampered.originalDecision.outcome = "competent";
  assert.deepEqual(
    [
      call("POE-APPEAL-012", { file: tampered }, qa).originalPreserved,
      call("POE-APPEAL-012", { file: tampered }, qa).intact,
    ],
    [false, false],
  );
  assert.match(
    call(
      "POE-APPEAL-012",
      { file: file({ currentDecisionRecord: { ...o, outcome: "competent" } }) },
      qa,
    ).problems[0],
    /recorded correction, not an overwrite/,
  );
  assert.match(
    call("POE-APPEAL-012", { file: file({ currentDecisionRecord: { ...o, id: "D2" } }) }, qa)
      .problems[0],
    /different decision/,
  );
  assert.match(
    call("POE-APPEAL-012", { file: file({ events: [...file().events].reverse() }) }, qa)
      .problems[0],
    /dated before/,
  );
  assert.equal(
    call(
      "POE-APPEAL-012",
      {
        file: file({
          documents: [
            { name: "a.pdf", sha256: H("a"), addedAt: "x" },
            { name: "b.pdf", sha256: H("a"), addedAt: "x" },
            { name: "c.pdf", sha256: "bad", addedAt: "x" },
          ],
        }),
      },
      qa,
    ).problems.length,
    2,
  );
  assert.notEqual(
    call("POE-APPEAL-012", { file: file({ appealId: "AP2" }) }, qa).fileSha256,
    ok.fileSha256,
  );
});
