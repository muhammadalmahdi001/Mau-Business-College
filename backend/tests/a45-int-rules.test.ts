import test from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/lib/a45-int-rules.js";
const d = (s: string) => new Date(s);
test("INT002 acknowledgement phrase and pending", () => {
  assert.equal(r.ackProblem("  i have READ and understood the academic integrity policy. "), null);
  assert.ok(r.ackProblem("ok"));
  assert.equal(
    r.pendingAcks([{ id: "a", title: "A", version: 2 }], [{ policyId: "a", version: 1 }]).length,
    1,
  );
  assert.equal(
    r.pendingAcks([{ id: "a", title: "A", version: 2 }], [{ policyId: "a", version: 2 }]).length,
    0,
  );
});
test("INT003 closed book limits resources", () => {
  assert.ok(r.resourceProblem({ openBook: false, resources: ["notes"], collaboration: "none" }));
  assert.equal(
    r.resourceProblem({ openBook: false, resources: ["calculator"], collaboration: "none" }),
    null,
  );
  assert.ok(r.resourceProblem({ openBook: true, resources: ["x"], collaboration: "none" }));
  assert.match(
    r.resourceSummary({ openBook: true, resources: ["notes"], collaboration: "discussion_only" }),
    /Open book/,
  );
});
test("INT004 AI levels", () => {
  assert.ok(r.aiProblem({ level: "none", allowedUses: ["outline"], disclosureRequired: true }));
  assert.ok(
    r.aiProblem({ level: "planning", allowedUses: ["draft_text"], disclosureRequired: true }),
  );
  assert.equal(
    r.aiProblem({ level: "editing", allowedUses: ["grammar_check"], disclosureRequired: true }),
    null,
  );
  assert.ok(r.aiProblem({ level: "full", allowedUses: [], disclosureRequired: true }));
  assert.ok(
    r.aiResourceConflict(
      { openBook: true, resources: ["ai_tools"], collaboration: "none" },
      { level: "none", allowedUses: [], disclosureRequired: true },
    ),
  );
});
test("INT005 declarations", () => {
  const ctx = {
    resources: { openBook: false, resources: ["calculator"], collaboration: "none" },
    ai: { level: "planning", allowedUses: ["outline"], disclosureRequired: true },
  };
  assert.equal(r.declarationProblem("originality", { original: true }, ctx), null);
  assert.ok(r.declarationProblem("originality", { original: false }, ctx));
  assert.ok(r.declarationProblem("resources", { used: ["notes"] }, ctx));
  assert.equal(r.declarationProblem("resources", { used: [] }, ctx), null);
  assert.ok(
    r.declarationProblem(
      "ai",
      { used: true, uses: ["draft_text"], description: "wrote a draft with it" },
      ctx,
    ),
  );
  assert.ok(r.declarationProblem("ai", { used: true, uses: ["outline"] }, ctx));
  assert.equal(
    r.declarationProblem(
      "ai",
      { used: true, uses: ["outline"], description: "asked for an outline" },
      ctx,
    ),
    null,
  );
  assert.ok(
    r.declarationProblem(
      "ai",
      { used: true, uses: ["outline"], description: "x".repeat(12) },
      { resources: null, ai: null },
    ),
  );
  assert.deepEqual(r.declarationGate(ctx, ["originality"]), ["resources", "ai"]);
});
test("INT008 citations", () => {
  const ok = `Learning is social (Vygotsky, 1978). Others agree [1].\n\nReferences\nVygotsky, L. (1978) Mind in Society.\n[1] Smith, J. 2020 Learning.`;
  const c = r.checkCitations(ok);
  assert.deepEqual(c.missingReferences, []);
  assert.equal(c.hasReferenceList, true);
  assert.ok(c.score >= 85);
  const bad = r.checkCitations(
    `As Piaget (1952) said, and (Bruner, 1966) too.\n\nReferences\nPiaget, J. (1952) The origins.\nDewey, J. (1938) Experience.`,
  );
  assert.deepEqual(bad.missingReferences, ["bruner 1966"]);
  assert.deepEqual(bad.unusedReferences, ["dewey 1938"]);
  assert.ok(bad.score < 100);
  const q = r.checkCitations(
    `He said “this is a very long quotation that clearly has more than eight words in it” and nothing else follows here.`,
  );
  assert.equal(q.uncitedQuotes, 1);
  assert.equal(r.checkCitations("(Smith, 2020) text only").hasReferenceList, false);
  assert.equal(r.citationVerdict({ ...c, score: 50 }), "incomplete");
});
test("INT011 evidence chain detects tampering", () => {
  const base = {
    caseId: "c",
    kind: "submission",
    title: "Essay",
    description: "Original submission file",
    sourceRef: null,
    authorisationRef: "CASE-1",
    collectedById: "u",
  };
  const a = { ...base, createdAt: d("2027-01-01") };
  const ha = r.evidenceHash(null, a);
  const b = { ...base, title: "Log", createdAt: d("2027-01-02") };
  const hb = r.evidenceHash(ha, b);
  const rows = [
    { ...a, contentHash: ha, prevHash: null },
    { ...b, contentHash: hb, prevHash: ha },
  ];
  assert.equal(r.verifyEvidenceChain(rows).ok, true);
  assert.deepEqual(r.verifyEvidenceChain([rows[0], { ...rows[1], description: "edited" }]), {
    ok: false,
    brokenAt: 1,
    problem: "This item was changed after it was recorded.",
  });
  assert.equal(r.verifyEvidenceChain([rows[1]]).ok, false);
  assert.ok(
    r.evidenceProblem({
      kind: "x",
      title: "abc",
      description: "long enough text",
      authorisationRef: "abc",
    }),
  );
  assert.ok(
    r.evidenceProblem({
      kind: "file",
      title: "abc",
      description: "long enough text",
      authorisationRef: "",
    }),
  );
});
test("INT014 request and status", () => {
  const now = d("2027-01-01");
  assert.ok(r.requestProblem({ body: "x".repeat(30), dueAt: d("2027-01-02") }, now));
  assert.equal(r.requestProblem({ body: "x".repeat(30), dueAt: d("2027-01-05") }, now), null);
  assert.equal(r.responseStatus({ dueAt: d("2027-01-05") }, null, d("2027-01-06")), "overdue");
  assert.equal(
    r.responseStatus({ dueAt: d("2027-01-05") }, d("2027-01-06"), d("2027-01-07")),
    "answered_late",
  );
});
test("INT015 human review gate", () => {
  const rv = {
    reviewerId: "r",
    finding: "concern_supported",
    recommendation: "sanction",
    evidenceReviewed: true,
    responseReviewed: true,
  };
  assert.ok(r.decisionGate({ to: "upheld", raisedBy: "TRAINER", evidenceCount: 0, reviews: [] }));
  assert.equal(
    r.decisionGate({ to: "upheld", raisedBy: "TRAINER", evidenceCount: 1, reviews: [rv] }),
    null,
  );
  assert.ok(r.decisionGate({ to: "upheld", raisedBy: "AI_FLAG", evidenceCount: 0, reviews: [rv] }));
  assert.ok(
    r.decisionGate({
      to: "upheld",
      raisedBy: "TRAINER",
      evidenceCount: 1,
      reviews: [{ ...rv, finding: "concern_unproven" }],
    }),
  );
  assert.equal(
    r.decisionGate({ to: "dismissed", raisedBy: "AI_FLAG", evidenceCount: 0, reviews: [] }),
    null,
  );
  assert.ok(
    r.reviewProblem(
      {
        finding: "concern_supported",
        recommendation: "dismiss",
        note: "x".repeat(25),
        evidenceReviewed: true,
        responseReviewed: true,
      },
      { hasEvidence: true, responseRequested: true },
    ),
  );
  assert.ok(
    r.reviewProblem(
      {
        finding: "no_concern",
        recommendation: "dismiss",
        note: "x".repeat(25),
        evidenceReviewed: false,
        responseReviewed: true,
      },
      { hasEvidence: true, responseRequested: false },
    ),
  );
});
test("INT017 access levels and redaction", () => {
  const base = { studentUserId: "s", assignedToId: "a", grantedUserIds: ["g"], openedById: "t" };
  assert.equal(r.accessLevel({ ...base, role: "SUPER_ADMIN", userId: "x" }), "full");
  assert.equal(r.accessLevel({ ...base, role: "REGISTRAR", userId: "a" }), "full");
  assert.equal(r.accessLevel({ ...base, role: "TRAINER", userId: "g" }), "full");
  assert.equal(r.accessLevel({ ...base, role: "STUDENT", userId: "s" }), "own");
  assert.equal(r.accessLevel({ ...base, role: "TRAINER", userId: "t" }), "summary");
  assert.equal(r.accessLevel({ ...base, role: "REGISTRAR", userId: "q" }), "none");
  assert.equal(
    r.accessLevel({ ...base, assignedToId: null, role: "REGISTRAR", userId: "q" }),
    "summary",
  );
  assert.equal(r.accessLevel({ ...base, role: "TRAINER", userId: "z" }), "none");
  const c = {
    id: "1",
    status: "under_review",
    raisedBy: "TRAINER",
    createdAt: d("2027-01-01"),
    description: "secret",
    sanction: null,
    decisionNote: null,
    studentId: "st",
    assignedToId: "a",
    submissionId: null,
  };
  assert.equal(r.redactCase(c, "none"), null);
  assert.equal((r.redactCase(c, "summary") as Record<string, unknown>).description, undefined);
  assert.equal((r.redactCase(c, "summary") as Record<string, unknown>).studentId, undefined);
  assert.equal((r.redactCase(c, "full") as Record<string, unknown>).description, "secret");
  assert.ok(
    r.grantProblem({
      granteeRole: "STUDENT",
      granteeUserId: "u",
      studentUserId: "s",
      reason: "long enough reason",
    }),
  );
  assert.ok(
    r.grantProblem({
      granteeRole: "TRAINER",
      granteeUserId: "s",
      studentUserId: "s",
      reason: "long enough reason",
    }),
  );
  assert.equal(
    r.grantProblem({
      granteeRole: "TRAINER",
      granteeUserId: "u",
      studentUserId: "s",
      reason: "teaches the unit",
    }),
    null,
  );
});
test("INT019 repeat tiers", () => {
  const now = d("2027-06-01");
  assert.deepEqual(r.repeatTier([d("2027-01-01")], now), { count: 1, tier: null });
  assert.equal(r.repeatTier([d("2027-01-01"), d("2026-06-01")], now).tier, "second_offence");
  assert.equal(
    r.repeatTier([d("2027-01-01"), d("2026-06-01"), d("2026-02-01"), d("2025-12-01")], now).tier,
    "disciplinary_panel",
  );
  assert.equal(r.repeatTier([d("2020-01-01"), d("2021-01-01")], now).count, 0);
  assert.ok(r.tierRecipientRoles("disciplinary_panel").includes("PRINCIPAL"));
});
test("INT020 remediation", () => {
  const now = d("2027-01-01");
  assert.equal(
    r.remediationProblem({ kind: "workshop", title: "Citing", dueAt: d("2027-01-15") }, now),
    null,
  );
  assert.ok(r.remediationProblem({ kind: "x", title: "Citing", dueAt: d("2027-01-15") }, now));
  assert.ok(
    r.remediationProblem({ kind: "workshop", title: "Citing", dueAt: d("2027-12-15") }, now),
  );
  assert.equal(r.remTransition("assigned", "submitted"), null);
  assert.ok(r.remTransition("verified", "assigned"));
  assert.equal(r.remStatus({ status: "assigned", dueAt: d("2026-12-01") }, now), "overdue");
});
test("INT021 measures", () => {
  assert.ok(r.measuresProblem(["x"]));
  assert.equal(r.measuresProblem(["oral_followup"]), null);
  assert.ok(
    r
      .recommendMeasures({ type: "ASSIGNMENT", takeHome: true, aiLevel: "full" })
      .includes("version_history"),
  );
  assert.equal(r.coverageLevel([]), "none");
  assert.equal(r.coverageLevel(["a", "b", "c"]), "good");
});
test("INT023 exposure", () => {
  assert.ok(r.exposureProblem({ maxExposures: 0, windowDays: 30 }));
  assert.equal(r.exposureStatus(89, 100), "ok");
  assert.equal(r.exposureStatus(90, 100), "near_limit");
  assert.equal(r.exposureStatus(100, 100), "retire");
  assert.equal(r.exposureStatus(1, 100, true), "retired");
  assert.equal(r.countInWindow([d("2027-01-01"), d("2020-01-01")], d("2027-02-01"), 90), 1);
});
test("INT029 false positives", () => {
  assert.ok(r.fpProblem({ reason: "x".repeat(20) }));
  assert.ok(r.fpProblem({ caseId: "c", reason: "short" }));
  assert.equal(r.fpProblem({ caseId: "c", reason: "x".repeat(20) }), null);
  const b = {
    reviewerId: "a",
    reporterId: "b",
    deciderId: "c",
    to: "flag_stands",
    resolution: "reviewed properly",
    status: "pending",
  };
  assert.equal(r.fpResolveProblem(b), null);
  assert.ok(r.fpResolveProblem({ ...b, reviewerId: "b" }));
  assert.ok(r.fpResolveProblem({ ...b, reviewerId: "c" }));
  assert.ok(r.fpResolveProblem({ ...b, status: "done" }));
  assert.equal(r.falsePositiveRate(1, 4), 25);
});
test("INT030 metrics and compare", () => {
  const m = r.caseMetrics([
    {
      status: "upheld",
      raisedBy: "TRAINER",
      sanction: "zero",
      createdAt: d("2027-01-01"),
      decidedAt: d("2027-01-11"),
    },
    {
      status: "under_review",
      raisedBy: "AI_FLAG",
      sanction: null,
      createdAt: d("2027-01-01"),
      decidedAt: null,
    },
  ]);
  assert.equal(m.total, 2);
  assert.equal(m.open, 1);
  assert.equal(m.medianDaysToDecision, 10);
  assert.deepEqual(r.compareMetrics({ a: 1, b: null }, { a: 3, c: 2 }).a, {
    before: 1,
    after: 3,
    change: 2,
  });
});
