import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, ev, cr, throws } from "./helpers";
const stu = actor("L1", "student");
test("POE-EVID-007: records a physical artefact and flags incomplete custody", () => {
  const r = call(
    "POE-EVID-007",
    { title: "Welded joint", description: "Butt weld sample, 6mm plate", criterionIds: ["C1"] },
    stu,
  );
  assert.equal(r.record.custodyComplete, false);
  assert.equal(
    call(
      "POE-EVID-007",
      {
        title: "T",
        description: "long description ok",
        custodian: "Workshop manager",
        location: "Cabinet 3",
        heldSince: "2026-09-01",
        criterionIds: ["C1"],
      },
      stu,
    ).record.custodyComplete,
    true,
  );
  throws(() =>
    call("POE-EVID-007", { title: "T", description: "long description ok", criterionIds: [] }, stu),
  );
});
test("POE-EVID-030: collaborative work needs team size, 25-word statement and confirmation", () => {
  assert.equal(call("POE-EVID-030", { individual: true }).acceptable, true);
  const r = call("POE-EVID-030", {
    individual: false,
    teamSize: 1,
    contributionStatement: "short",
  });
  assert.equal(r.problems.length, 3);
  assert.equal(
    call("POE-EVID-030", {
      individual: false,
      teamSize: 3,
      contributionStatement: Array(26).fill("word").join(" "),
      teammateConfirmations: ["t1"],
    }).acceptable,
    true,
  );
});
test("POE-EVID-036: requires meaningful alt text, captions and transcripts", () => {
  assert.equal(call("POE-EVID-036", { mime: "image/png", altText: "photo" }).ok, false);
  assert.equal(
    call("POE-EVID-036", {
      mime: "image/png",
      altText: "Learner measuring a flange with a vernier caliper",
    }).ok,
    true,
  );
  assert.equal(call("POE-EVID-036", { mime: "video/mp4" }).ok, false);
  assert.equal(call("POE-EVID-036", { mime: "audio/mpeg", transcript: "text" }).ok, true);
});
test("POE-EVID-037: validates type, extension, size and suspicious names", () => {
  assert.equal(
    call("POE-EVID-037", { fileName: "a.pdf", mime: "application/pdf", sizeBytes: 10 }).ok,
    true,
  );
  assert.equal(
    call("POE-EVID-037", { fileName: "a.exe", mime: "application/x-msdownload", sizeBytes: 10 }).ok,
    false,
  );
  assert.equal(
    call("POE-EVID-037", { fileName: "a.pdf", mime: "image/png", sizeBytes: 10 }).ok,
    false,
  );
  assert.equal(
    call("POE-EVID-037", { fileName: "a.pdf", mime: "application/pdf", sizeBytes: 999999999 }).ok,
    false,
  );
  assert.equal(
    call("POE-EVID-037", { fileName: "../a.pdf", mime: "application/pdf", sizeBytes: 1 }).ok,
    false,
  );
});
test("POE-EVID-038: resumable upload tracks chunks, is idempotent and detects conflicts", () => {
  let r = call("POE-EVID-038", { op: "start", uploadId: "u", totalBytes: 250, chunkSize: 100 });
  assert.deepEqual(r.missing, [0, 1, 2]);
  r = call("POE-EVID-038", { op: "chunk", session: r.session, index: 2, bytes: 50, hash: "h2" });
  r = call("POE-EVID-038", { op: "chunk", session: r.session, index: 0, bytes: 100, hash: "h0" });
  assert.deepEqual(r.missing, [1]);
  const d = call("POE-EVID-038", {
    op: "chunk",
    session: r.session,
    index: 0,
    bytes: 100,
    hash: "h0",
  });
  assert.equal(d.duplicate, true);
  throws(
    () =>
      call("POE-EVID-038", { op: "chunk", session: r.session, index: 0, bytes: 100, hash: "zz" }),
    /different content/,
  );
  throws(
    () => call("POE-EVID-038", { op: "chunk", session: r.session, index: 1, bytes: 99, hash: "x" }),
    /should be 100/,
  );
  r = call("POE-EVID-038", { op: "chunk", session: r.session, index: 1, bytes: 100, hash: "h1" });
  assert.equal(r.complete, true);
  assert.equal(r.progressPct, 100);
});
test("POE-EVID-040: staged submission requires mapping, description and valid file", () => {
  assert.equal(call("POE-EVID-040", { status: "draft", to: "staged" }, stu).status, "staged");
  throws(() => call("POE-EVID-040", { status: "draft", to: "submitted" }, stu), /not|cannot/);
  throws(
    () =>
      call(
        "POE-EVID-040",
        {
          status: "staged",
          to: "submitted",
          checks: { hasMapping: false, hasDescription: true, validFile: true },
        },
        stu,
      ),
    /required/,
  );
  assert.equal(
    call(
      "POE-EVID-040",
      {
        status: "staged",
        to: "submitted",
        checks: { hasMapping: true, hasDescription: true, validFile: true },
      },
      stu,
    ).status,
    "submitted",
  );
});
test("POE-EVID-041: submitted evidence is versioned, accepted evidence is locked", () => {
  const ex = { id: "E1", status: "submitted", version: 1, sha256: "a" };
  assert.equal(
    call("POE-EVID-041", { existing: ex, incomingSha256: "a", newId: "E2" }, stu).action,
    "no_change",
  );
  const r = call("POE-EVID-041", { existing: ex, incomingSha256: "b", newId: "E2" }, stu);
  assert.deepEqual(r.next, { id: "E2", supersedes: "E1", version: 2 });
  assert.equal(
    call(
      "POE-EVID-041",
      { existing: { ...ex, status: "draft" }, incomingSha256: "b", newId: "E2" },
      stu,
    ).action,
    "replace_in_place",
  );
  throws(
    () =>
      call(
        "POE-EVID-041",
        { existing: { ...ex, status: "accepted" }, incomingSha256: "b", newId: "E2" },
        stu,
      ),
    /locked/,
  );
});
test("POE-EVID-042: withdrawal blocked during review; resubmissions limited", () => {
  assert.equal(
    call(
      "POE-EVID-042",
      {
        evidence: { status: "submitted", resubmissions: 0 },
        action: "withdraw",
        reason: "wrong file",
      },
      stu,
    ).status,
    "withdrawn",
  );
  throws(
    () =>
      call(
        "POE-EVID-042",
        {
          evidence: { status: "submitted", resubmissions: 0 },
          action: "withdraw",
          reason: "wrong file",
          underReview: true,
        },
        stu,
      ),
    /under active review/,
  );
  assert.equal(
    call(
      "POE-EVID-042",
      {
        evidence: { status: "withdrawn", resubmissions: 1 },
        action: "resubmit",
        reason: "fixed file",
      },
      stu,
    ).resubmissions,
    2,
  );
  throws(
    () =>
      call(
        "POE-EVID-042",
        {
          evidence: { status: "withdrawn", resubmissions: 3 },
          action: "resubmit",
          reason: "again",
        },
        stu,
      ),
    /limit/,
  );
});
test("POE-EVID-045: stable evidence ids with check character", () => {
  const a = call("POE-EVID-045", { portfolioId: "POE-2026-ABCDEFGHJK-C", sequence: 7 }).id;
  assert.match(a, /^EV-[0-9A-Z]{6}-00007-[0-9A-Z]$/);
  assert.equal(a, call("POE-EVID-045", { portfolioId: "POE-2026-ABCDEFGHJK-C", sequence: 7 }).id);
  throws(() => call("POE-EVID-045", { portfolioId: "P", sequence: 0 }));
});
test("POE-EVID-047: normalises, de-duplicates and caps tags", () => {
  const r = call(
    "POE-EVID-047",
    { existing: ["Welding"], add: ["Safe Work", "x", "welding"], remove: [] },
    stu,
  );
  assert.deepEqual(r.tags, ["safe-work", "welding"]);
  assert.deepEqual(r.rejected, ["x"]);
  throws(
    () => call("POE-EVID-047", { existing: [], add: ["aa", "bb", "cc"], maxTags: 2 }, stu),
    /at most/,
  );
});
test("POE-EVID-048: filters, sorts and paginates evidence", () => {
  const list = [
    ev({ id: "A", title: "Weld report", collectedAt: "2026-01-01" }),
    ev({ id: "B", title: "Lathe", collectedAt: "2026-02-01", tags: ["safety"] }),
    ev({ id: "C", title: "Other", collectedAt: "2026-03-01", status: "draft" }),
  ];
  assert.deepEqual(
    call("POE-EVID-048", { evidence: list, q: { text: "weld" } }).items.map((e: any) => e.id),
    ["A"],
  );
  assert.deepEqual(
    call("POE-EVID-048", { evidence: list, q: { status: ["submitted"] } }).items.map(
      (e: any) => e.id,
    ),
    ["B", "A"],
  );
  const p = call("POE-EVID-048", { evidence: list, q: { pageSize: 2, page: 2 } });
  assert.equal(p.items.length, 1);
  assert.equal(p.pages, 2);
});
test("POE-EVID-050: exports canonical metadata with a verifiable hash", () => {
  const r = call("POE-EVID-050", {
    evidence: [ev()],
    mappings: [{ evidenceId: "E1", criterionId: "C9" }],
    redact: ["sizeBytes"],
  });
  assert.equal(r.count, 1);
  assert.ok(!r.metadataJson.includes("sizeBytes"));
  assert.ok(r.metadataJson.includes("C9"));
  assert.equal(r.metadataSha256.length, 64);
});
test("POE-EVID-043: submission record binds actor, owner and delegate", () => {
  const r = call(
    "POE-EVID-043",
    { evidenceId: "E", submitterId: "L1", ownerId: "L1", identityMethod: "session" },
    stu,
  );
  assert.equal(r.record.onBehalfOf, undefined);
  throws(
    () =>
      call(
        "POE-EVID-043",
        { evidenceId: "E", submitterId: "X", ownerId: "L1", identityMethod: "session" },
        stu,
      ),
    /authenticated/,
  );
  throws(
    () =>
      call(
        "POE-EVID-043",
        { evidenceId: "E", submitterId: "L1", ownerId: "L2", identityMethod: "session" },
        stu,
      ),
    /owner/,
  );
});
test("POE-EVID-046: groups evidence by unit with folio numbers", () => {
  const r = call("POE-EVID-046", {
    evidence: [
      ev({ id: "E1", criterionIds: ["C1"] }),
      ev({ id: "E2", criterionIds: ["C2"] }),
      ev({ id: "E3", criterionIds: [] }),
    ],
    criteriaUnit: { C1: "U1", C2: "U2" },
  });
  assert.equal(r.length, 3);
  assert.equal(r[0].unitId, "__unmapped__");
});

test("POE-QUAL-002: sufficiency by item count, distinct sources and observed item", () => {
  const r = call("POE-QUAL-002", {
    rules: [{ criterionId: "C1", minItems: 2, minDistinctSources: 2, requireObservedItem: true }],
    evidence: [ev(), ev({ id: "E2" })],
  });
  assert.equal(r[0].sufficient, false);
  assert.equal(r[0].reasons.length, 2);
  assert.equal(
    call("POE-QUAL-002", {
      rules: [{ criterionId: "C1", minItems: 2, minDistinctSources: 2, requireObservedItem: true }],
      evidence: [ev(), ev({ id: "E2", source: "trainer", kind: "observation" })],
    })[0].sufficient,
    true,
  );
});
test("POE-QUAL-003: currency by age limit and expiry", () => {
  const r = call("POE-QUAL-003", {
    evidence: [
      ev({ collectedAt: "2026-10-01T00:00:00Z" }),
      ev({ id: "E2", collectedAt: "2024-01-01T00:00:00Z" }),
      ev({ id: "E3", collectedAt: "2026-10-01T00:00:00Z", validUntil: "2026-10-10T00:00:00Z" }),
    ],
    maxAgeDays: 365,
  });
  assert.deepEqual(
    r.map((x: any) => x.current),
    [true, false, false],
  );
  assert.equal(r[2].expired, true);
});
test("POE-QUAL-009: duplicate hashes in scope; cross-learner identity hidden from learners", () => {
  const pool = [
    { evidenceId: "X", learnerId: "L2", portfolioId: "P2", sha256: "h" },
    { evidenceId: "Y", learnerId: "L1", portfolioId: "P1", sha256: "h" },
  ];
  const c = { evidenceId: "N", learnerId: "L1", portfolioId: "P1", sha256: "h" };
  const l = call("POE-QUAL-009", { candidate: c, pool, scope: "institution" }, stu);
  assert.deepEqual(
    l.duplicates.map((d: any) => d.evidenceId),
    ["Y"],
  );
  assert.equal(l.crossLearnerCount, 1);
  const v = call(
    "POE-QUAL-009",
    { candidate: c, pool, scope: "institution" },
    actor("V1", "internal_verifier"),
  );
  assert.equal(v.duplicates.length, 2);
  assert.equal(
    call("POE-QUAL-009", { candidate: c, pool, scope: "portfolio" }, stu).crossLearnerCount,
    0,
  );
});
test("POE-QUAL-011: metadata inconsistencies require human review", () => {
  const r = call("POE-QUAL-011", {
    declaredCollectedAt: "2026-10-02",
    fileCreatedAt: "2026-10-09",
    uploadedAt: "2026-10-01",
    declaredMime: "image/png",
    sniffedMime: "image/jpeg",
  });
  assert.equal(r.requiresHumanReview, true);
  assert.deepEqual(r.findings.map((f: any) => f.code).sort(), [
    "CREATED_AFTER_DECLARED",
    "FUTURE_COLLECTION",
    "MIME_MISMATCH",
  ]);
  assert.equal(
    call("POE-QUAL-011", {
      declaredCollectedAt: "2026-09-01",
      uploadedAt: "2026-09-02",
      declaredMime: "a",
    }).requiresHumanReview,
    false,
  );
});
test("POE-QUAL-014: team evidence without enough contribution statement is flagged", () => {
  const r = call("POE-QUAL-014", {
    evidence: [
      ev({ individual: false }),
      ev({ id: "E2", individual: false, contributionStatement: "x".repeat(60) }),
      ev({ id: "E3", individual: true }),
    ],
  });
  assert.deepEqual(
    r.map((x: any) => x.evidenceId),
    ["E1"],
  );
});
test("POE-QUAL-019: flags hash mismatch non-accusatorily", () => {
  const r = call("POE-QUAL-019", { storedSha256: "a", currentSha256: "b" });
  assert.equal(r.flagged, true);
  assert.equal(r.misconductDetermined, false);
  assert.match(r.recommendedAction, /no conclusion/i);
  assert.equal(call("POE-QUAL-019", { storedSha256: "a", currentSha256: "a" }).flagged, false);
});
test("POE-QUAL-020: rejection needs coded reason and explanation", () => {
  const a = actor("A1", "internal_assessor");
  assert.equal(
    call(
      "POE-QUAL-020",
      {
        evidenceId: "E",
        reasonCode: "insufficient",
        explanation: "Photo does not show the full procedure.",
      },
      a,
    ).rejection.by,
    "A1",
  );
  throws(() =>
    call("POE-QUAL-020", { evidenceId: "E", reasonCode: "nope", explanation: "x".repeat(30) }, a),
  );
  throws(
    () =>
      call(
        "POE-QUAL-020",
        { evidenceId: "E", reasonCode: "other", explanation: "x".repeat(25) },
        a,
      ),
    /fuller/,
  );
  throws(
    () =>
      call(
        "POE-QUAL-020",
        { evidenceId: "E", reasonCode: "insufficient", explanation: "x".repeat(30) },
        stu,
      ),
    /role/,
  );
});
test("POE-QUAL-024: missing vs rejected vs in progress vs usable", () => {
  const r = call("POE-QUAL-024", {
    criteria: [cr("C1"), cr("C2"), cr("C3"), cr("C4")],
    evidence: [
      ev({ criterionIds: ["C1"] }),
      ev({ id: "E2", criterionIds: ["C2"], status: "rejected" }),
      ev({ id: "E3", criterionIds: ["C3"], status: "draft" }),
    ],
  });
  assert.deepEqual(
    r.map((x: any) => x.state),
    ["usable", "rejected_only", "in_progress", "missing"],
  );
});
test("POE-QUAL-026: override needs reasons and cannot be self-cleared", () => {
  const a = actor("A1", "internal_assessor");
  assert.equal(
    call(
      "POE-QUAL-026",
      {
        evidenceId: "E",
        automatedFlag: "dup",
        override: "dismiss",
        reason: "Learner re-used own certified drawing legitimately.",
      },
      a,
    ).override.by,
    "A1",
  );
  throws(
    () =>
      call(
        "POE-QUAL-026",
        {
          evidenceId: "E",
          automatedFlag: "dup",
          override: "dismiss",
          reason: "Learner re-used own certified drawing legitimately.",
          flagRaisedBy: "A1",
        },
        a,
      ),
    /raised/,
  );
  throws(() =>
    call(
      "POE-QUAL-026",
      { evidenceId: "E", automatedFlag: "dup", override: "dismiss", reason: "short" },
      a,
    ),
  );
});
test("POE-QUAL-028: summary counts failures and unchecked authenticity", () => {
  const r = call("POE-QUAL-028", {
    assessments: [
      { evidenceId: "a", valid: true, sufficient: true, current: true, authentic: true },
      { evidenceId: "b", valid: false, authentic: null },
      { evidenceId: "c", current: false, authentic: false },
    ],
  });
  assert.equal(r.passedAll, 1);
  assert.deepEqual(r.failedBy, { valid: 1, sufficient: 0, current: 1, authentic: 1 });
  assert.equal(r.authenticityUnchecked, 1);
});
test("POE-QUAL-030: automated decisions are refused", () => {
  assert.equal(
    call("POE-QUAL-030", {
      decidedBy: "A1",
      decidedByKind: "human",
      basedOnAutomatedFlagOnly: false,
      outcome: "competent",
    }).permitted,
    true,
  );
  throws(
    () =>
      call("POE-QUAL-030", {
        decidedBy: "bot",
        decidedByKind: "ai",
        basedOnAutomatedFlagOnly: false,
        outcome: "competent",
      }),
    /human/,
  );
  throws(
    () =>
      call("POE-QUAL-030", {
        decidedBy: "A1",
        decidedByKind: "human",
        basedOnAutomatedFlagOnly: true,
        outcome: "nyc",
      }),
    /solely/,
  );
});

test("POE-FOL-001: ordered index with stable folio refs and physical references", () => {
  const items = [
    {
      evidenceId: "E2",
      title: "b",
      unitId: "U2",
      unitCode: "U2",
      criterionCodes: ["2.1"],
      collectedAt: "2026-02-01",
    },
    {
      evidenceId: "E1",
      title: "a",
      unitId: "U1",
      unitCode: "U1",
      criterionCodes: ["1.1"],
      collectedAt: "2026-03-01",
    },
  ];
  const r = call("POE-FOL-001", { items, orderBy: "unit", physicalRefs: { E2: "Cabinet 3" } });
  assert.deepEqual(
    r.map((x: any) => x.ref),
    ["F001", "F002"],
  );
  assert.equal(r[0].evidenceId, "E1");
  assert.equal(r[1].location, "physical");
  assert.equal(call("POE-FOL-001", { items, orderBy: "date" })[0].evidenceId, "E2");
});
test("POE-FOL-003: hierarchical numbering for the table of contents", () => {
  const r = call("POE-FOL-003", {
    sections: [
      { title: "A", level: 1, page: 1 },
      { title: "A1", level: 2, page: 2 },
      { title: "A2", level: 2, page: 3 },
      { title: "B", level: 1, page: 4 },
      { title: "B1", level: 2, page: 5 },
    ],
  });
  assert.deepEqual(
    r.map((x: any) => x.number),
    ["1", "1.1", "1.2", "2", "2.1"],
  );
});
test("POE-FOL-004: folio sheet lists evidence with unique covered criteria", () => {
  const r = call("POE-FOL-004", {
    unitCode: "U1",
    folio: 2,
    evidence: [
      { evidenceId: "E1", title: "t", criterionCodes: ["1.2", "1.1"], status: "submitted" },
      { evidenceId: "E2", title: "t2", criterionCodes: ["1.1"], status: "submitted" },
    ],
  });
  assert.equal(r.header, "Folio 2 - U1");
  assert.deepEqual(r.criteriaCovered, ["1.1", "1.2"]);
});
test("POE-FOL-016: missing and empty mandatory sections", () => {
  const r = call("POE-FOL-016", {
    required: [
      { key: "a", title: "A" },
      { key: "b", title: "B" },
      { key: "c", title: "C" },
    ],
    present: [
      { key: "a", blocks: 2 },
      { key: "b", blocks: 0 },
    ],
  });
  assert.deepEqual([r.missing, r.empty, r.complete], [["c"], ["b"], false]);
});
test("POE-FOL-017: broken and withdrawn evidence references", () => {
  const r = call("POE-FOL-017", {
    references: [
      { from: "p1", evidenceId: "E1" },
      { from: "p2", evidenceId: "E9" },
      { from: "p3", evidenceId: "E2" },
    ],
    existingEvidenceIds: ["E1", "E2"],
    withdrawnIds: ["E2"],
  });
  assert.deepEqual(
    r.map((x: any) => x.problem),
    ["not_found", "withdrawn"],
  );
});
test("POE-FOL-020: manifest is deterministic regardless of input order", () => {
  const items = [
    { evidenceId: "E2", sha256: "b", versionNo: 1, folioRef: "F002" },
    { evidenceId: "E1", sha256: "a", versionNo: 1, folioRef: "F001" },
  ];
  const a = call("POE-FOL-020", { portfolioId: "P", assemblyVersion: 1, items });
  const b = call("POE-FOL-020", {
    portfolioId: "P",
    assemblyVersion: 1,
    items: [...items].reverse(),
  });
  assert.equal(a.manifestSha256, b.manifestSha256);
  assert.equal(a.manifest.items[0].folioRef, "F001");
});
test("POE-FOL-025: seals content and detects silent change", () => {
  const content = { items: [1, 2, 3], b: { y: 1, x: 2 } };
  const s = call("POE-FOL-025", { op: "seal", content }).sealSha256;
  assert.equal(
    call("POE-FOL-025", {
      op: "verify",
      content: { b: { x: 2, y: 1 }, items: [1, 2, 3] },
      sealSha256: s,
    }).intact,
    true,
  );
  assert.equal(
    call("POE-FOL-025", { op: "verify", content: { ...content, items: [1, 2, 4] }, sealSha256: s })
      .intact,
    false,
  );
});
