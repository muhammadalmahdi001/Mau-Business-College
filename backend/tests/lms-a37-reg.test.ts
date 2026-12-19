import test from "node:test";
import assert from "node:assert/strict";
import * as G from "../src/lib/a37-reg-rules.ts";
import { FEATURE_CATALOGUE } from "../src/lib/feature-catalogue.ts";
const now = new Date("2027-01-20T09:00:00Z");
const D = 86_400_000;
test("REG002: citations", () => {
  const ok = {
    kind: "clause",
    reference: "4.2(b)",
    document: "TVETA Standards",
    version: "2023 revision",
  };
  assert.equal(G.citationProblem(ok), null);
  assert.match(G.citationProblem({ ...ok, kind: "footnote" })!, /Kind/);
  assert.match(G.citationProblem({ ...ok, reference: "" })!, /reference/);
  assert.match(G.citationProblem({ ...ok, document: "x" })!, /Name the regulation/);
  assert.match(G.citationProblem({ ...ok, version: "" })!, /edition/);
  assert.match(G.citationProblem({ ...ok, quote: "x".repeat(301) })!, /300/);
  assert.match(G.citationProblem({ ...ok, kind: "url", url: "http://x.org" })!, /https/);
  assert.equal(G.citationProblem({ ...ok, kind: "url", url: "https://tveta.go.ke/std" }), null);
  assert.equal(G.citationLabel(ok), "TVETA Standards (2023 revision), clause 4.2(b)");
  assert.equal(G.citationState([]), "none");
  assert.equal(G.citationState([{ verifiedAt: null }]), "unverified");
  assert.equal(G.citationState([{ verifiedAt: null }, { verifiedAt: now }]), "verified");
  assert.match(G.citationVerifyProblem("a", "a", "QA_OFFICER")!, /second person/);
  assert.match(G.citationVerifyProblem("b", "a", "TRAINER")!, /Only/);
  assert.equal(G.citationVerifyProblem("b", "a", "QA_OFFICER"), null);
});
test("REG003: versions and re-review", () => {
  const a: G.Snapshot = {
    requirement: "Keep records 7 years",
    regulator: "TVETA",
    category: "general",
    mandatory: true,
    sourceDocument: "Std",
    sourceVersion: "2022",
    effectiveFrom: "2022-01-01",
  };
  const b = { ...a, requirement: "Keep records 10 years", sourceVersion: "2024", category: "ict" };
  const d = G.diffSnapshots(a, b);
  assert.deepEqual(
    d.map((x) => x.field),
    ["requirement", "category", "sourceVersion"],
  );
  assert.deepEqual(G.diffSnapshots(a, a), []);
  assert.match(G.revisionProblem(0, "note here")!, /Nothing changed/);
  assert.match(G.revisionProblem(1, "hi")!, /5\+/);
  assert.equal(G.revisionProblem(1, "Regulation amended"), null);
  assert.equal(G.needsReReview(["requirement"]), true);
  assert.equal(G.needsReReview(["category"]), false);
  assert.equal(G.versionLabel(3), "v3");
});
test("REG004: applicability", () => {
  const ctx = { mandatory: true, role: "QA_OFFICER" };
  assert.equal(
    G.applicabilityProblem({ status: "applicable", reason: "", appliesTo: [] }, ctx),
    null,
  );
  assert.match(
    G.applicabilityProblem({ status: "maybe", reason: "", appliesTo: [] }, ctx)!,
    /Status/,
  );
  assert.match(
    G.applicabilityProblem(
      { status: "not_applicable", reason: "short", appliesTo: [] },
      { ...ctx, mandatory: false },
    )!,
    /Explain why/,
  );
  assert.match(
    G.applicabilityProblem(
      { status: "conditional", reason: "Only applies to distance learners", appliesTo: [] },
      ctx,
    )!,
    /what it applies to/,
  );
  assert.match(
    G.applicabilityProblem(
      { status: "not_applicable", reason: "We run no boarding facility", appliesTo: [] },
      ctx,
    )!,
    /principal/,
  );
  assert.equal(
    G.applicabilityProblem(
      { status: "not_applicable", reason: "We run no boarding facility", appliesTo: [] },
      { ...ctx, role: "PRINCIPAL" },
    ),
    null,
  );
  assert.equal(G.applicabilityStale(new Date(now.getTime() - 400 * D), 365, now), true);
  assert.equal(G.applicabilityStale(new Date(now.getTime() - 10 * D), 365, now), false);
  assert.equal(G.effectiveApplicability([]), "under_review");
});
test("REG005: feature mapping against the real register", () => {
  assert.ok(Object.keys(FEATURE_CATALOGUE).length > 1500);
  assert.ok(FEATURE_CATALOGUE["SEC044"]);
  assert.ok(FEATURE_CATALOGUE["REG030"]);
  assert.equal(G.featureMapProblem("SEC044", FEATURE_CATALOGUE, []), null);
  assert.match(G.featureMapProblem("sec44", FEATURE_CATALOGUE, [])!, /look like/);
  assert.match(
    G.featureMapProblem("ZZZ999", FEATURE_CATALOGUE, [])!,
    /not in the feature register/,
  );
  assert.match(G.featureMapProblem("SEC044", FEATURE_CATALOGUE, ["SEC044"])!, /already mapped/);
  assert.deepEqual(
    G.featureCoverage(
      [
        { id: "a", mandatory: true },
        { id: "b", mandatory: false },
        { id: "c", mandatory: true },
      ],
      [{ requirementId: "a" }],
    ),
    { total: 3, mapped: 1, unmappedMandatory: ["c"], pct: 33 },
  );
});
test("REG006/REG007: course and assessment mapping", () => {
  assert.deepEqual(
    G.inheritedFor(["r1", "r2"], ["r2", "r3"], ["r4"]).sort((a, b) =>
      a.requirementId.localeCompare(b.requirementId),
    ),
    [
      { requirementId: "r1", via: "programme" },
      { requirementId: "r2", via: "unit" },
      { requirementId: "r3", via: "unit" },
      { requirementId: "r4", via: "course" },
    ],
  );
  assert.match(G.bulkMapProblem(0, 1)!, /at least one course/);
  assert.match(G.bulkMapProblem(201, 1)!, /200/);
  assert.match(G.bulkMapProblem(1, 0)!, /at least one requirement/);
  assert.match(G.bulkMapProblem(1, 21)!, /20/);
  assert.equal(G.bulkMapProblem(5, 5), null);
  assert.deepEqual(
    G.assessmentCoverage(
      [
        { id: "a", mapped: 2 },
        { id: "b", mapped: 0 },
      ],
      1,
    ),
    { total: 2, covered: 1, gaps: ["b"] },
  );
  assert.deepEqual(G.assessmentCategories("EXAM"), ["assessment"]);
  assert.ok(G.COMPLIANCE_TARGETS.includes("assessment"));
});
test("REG011: owners", () => {
  const ok = {
    kind: "owner",
    userRole: "QA_OFFICER",
    active: true,
    requirementCategory: "ict",
    existingKinds: [] as string[],
  };
  assert.equal(G.ownerProblem(ok), null);
  assert.match(G.ownerProblem({ ...ok, kind: "boss" })!, /Kind/);
  assert.match(G.ownerProblem({ ...ok, active: false })!, /not active/);
  assert.match(G.ownerProblem({ ...ok, userRole: "STUDENT" })!, /staff/);
  assert.match(G.ownerProblem({ ...ok, existingKinds: ["owner"] })!, /transfer/);
  assert.equal(G.ownerProblem({ ...ok, kind: "backup", existingKinds: ["owner"] }), null);
  assert.match(G.reviewerConflict("a", "a")!, /different/);
  assert.equal(G.reviewerConflict("a", "b"), null);
  assert.deepEqual(
    G.ownerGaps(
      [
        { id: "1", mandatory: true },
        { id: "2", mandatory: false },
      ],
      [
        { requirementId: "1", kind: "owner", active: false },
        { requirementId: "2", kind: "owner", active: true },
      ],
    ),
    [{ id: "1", mandatory: true }],
  );
});
test("REG012: review schedule", () => {
  assert.equal(G.nextReviewFrom("general", now, false).getTime(), now.getTime() + 365 * D);
  assert.equal(G.nextReviewFrom("general", now, true).getTime(), now.getTime() + 180 * D);
  assert.equal(G.nextReviewFrom("ict", now, false).getTime(), now.getTime() + 180 * D);
  assert.match(G.reviewDateProblem(new Date(now.getTime() - 3 * D), now)!, /past/);
  assert.match(G.reviewDateProblem(new Date(now.getTime() + 4 * 365 * D), now)!, /three years/);
  assert.equal(G.reviewDateProblem(new Date(now.getTime() + 30 * D), now), null);
  assert.equal(G.reviewBucket(null, now), "never");
  assert.equal(G.reviewBucket(new Date(now.getTime() - D), now), "overdue");
  assert.equal(G.reviewBucket(new Date(now.getTime() + 5 * D), now), "due_7");
  assert.equal(G.reviewBucket(new Date(now.getTime() + 20 * D), now), "due_30");
  assert.equal(G.reviewBucket(new Date(now.getTime() + 90 * D), now), "later");
  assert.equal(G.reminderFor(new Date(now.getTime() + 20 * D), now, []), 30);
  assert.equal(G.reminderFor(new Date(now.getTime() + 20 * D), now, [30]), null);
  assert.equal(G.reminderFor(new Date(now.getTime() + 5 * D), now, [30]), 7);
  assert.equal(G.reminderFor(new Date(now.getTime() - D), now, [30, 7]), 0);
  assert.equal(G.reminderFor(new Date(now.getTime() + 60 * D), now, []), null);
  assert.equal(G.escalateOverdue(new Date(now.getTime() - 15 * D), now), true);
  assert.equal(G.escalateOverdue(new Date(now.getTime() - 5 * D), now), false);
  assert.match(
    G.icsEvent({ id: "x", title: "Review: a, b; c", due: new Date("2027-02-01T00:00:00Z") }),
    /DTSTART;VALUE=DATE:20270201\r\nSUMMARY:Review: a  b  c/,
  );
});
test("REG023/REG030: review history and sign-off", () => {
  const ok = {
    outcome: "confirmed",
    notes: "Checked policy and logs",
    nextDue: new Date(now.getTime() + 100 * D),
    evidenceCount: 1,
  };
  assert.equal(G.reviewProblem(ok, now), null);
  assert.match(G.reviewProblem({ ...ok, outcome: "x" }, now)!, /Outcome/);
  assert.match(G.reviewProblem({ ...ok, notes: "ok" }, now)!, /10\+/);
  assert.match(G.reviewProblem({ ...ok, evidenceCount: 0 }, now)!, /evidence/);
  assert.equal(G.reviewProblem({ ...ok, outcome: "issue_found", evidenceCount: 0 }, now), null);
  assert.match(G.reviewProblem({ ...ok, nextDue: new Date(now.getTime() - 5 * D) }, now)!, /past/);
  const t = G.reviewTimeline([
    {
      id: "1",
      reviewedAt: new Date(now.getTime() - 10 * D),
      outcome: "issue_found",
      reviewerId: "a",
      signedOff: false,
    },
    {
      id: "2",
      reviewedAt: new Date(now.getTime() - 2 * D),
      outcome: "confirmed",
      reviewerId: "a",
      signedOff: true,
    },
  ]);
  assert.equal(t.reviews[0].id, "2");
  assert.equal(t.confirmed, 1);
  assert.equal(t.issues, 1);
  assert.deepEqual(t.lastConfirmedAt, new Date(now.getTime() - 2 * D));
  const s = {
    reviewerId: "a",
    signerId: "b",
    signerRole: "PRINCIPAL",
    outcome: "confirmed",
    evidenceCount: 2,
    citationState: "verified",
    applicability: "applicable",
    alreadySigned: false,
  };
  assert.equal(G.signOffProblem(s), null);
  assert.match(G.signOffProblem({ ...s, alreadySigned: true })!, /already/);
  assert.match(G.signOffProblem({ ...s, signerRole: "TRAINER" })!, /Only/);
  assert.match(G.signOffProblem({ ...s, signerId: "a" })!, /second person/);
  assert.match(G.signOffProblem({ ...s, outcome: "issue_found" })!, /issue/);
  assert.match(G.signOffProblem({ ...s, evidenceCount: 0 })!, /evidence/);
  assert.match(G.signOffProblem({ ...s, citationState: "unverified" })!, /citation/);
  assert.match(G.signOffProblem({ ...s, applicability: "under_review" })!, /applies/);
});
test("REG026: retention mapping", () => {
  assert.equal(G.retentionLinkProblem({ recordClass: "support_attachments", minDays: 365 }), null);
  assert.match(G.retentionLinkProblem({ recordClass: "Bad Class", minDays: 1 })!, /record-class/);
  assert.match(G.retentionLinkProblem({ recordClass: "failed_logins", minDays: 0 })!, /1 day/);
  const links = [
    { requirementId: "r", recordClass: "failed_logins", minDays: 90 },
    { requirementId: "r", recordClass: "csp_reports", minDays: 30, maxDays: 60 },
    { requirementId: "r", recordClass: "sso_states", minDays: null },
    { requirementId: "r", recordClass: "nothing", minDays: 1 },
    { requirementId: "r", recordClass: "abuse_challenges", minDays: 1 },
  ];
  const rules = [
    { recordClass: "failed_logins", retainDays: 60, enabled: true, action: "delete" },
    { recordClass: "csp_reports", retainDays: 90, enabled: true, action: "delete" },
    { recordClass: "sso_states", retainDays: 10, enabled: true, action: "delete" },
    { recordClass: "abuse_challenges", retainDays: 30, enabled: false, action: "delete" },
  ];
  const r = G.retentionCompliance(links, rules);
  assert.deepEqual(
    r.map((x) => x.ok),
    [false, false, true, false, false],
  );
  assert.match(r[0].problem!, /at least 90/);
  assert.match(r[1].problem!, /at most 60/);
  assert.match(r[3].problem!, /No retention rule/);
  assert.match(r[4].problem!, /switched off/);
});
test("REG027: access-control evidence", () => {
  const f: G.AccessFacts = {
    roleCounts: { TRAINER: 10 },
    privilegedActive: 4,
    privilegedWithMfa: 4,
    staffMfaPolicy: true,
    lastAccessReviewAt: new Date(now.getTime() - 30 * D),
    lastPrivilegedReviewAt: new Date(now.getTime() - 30 * D),
    serviceAccounts: 2,
    serviceAccountsOverScoped: 0,
    sessionTimeoutMinutes: 480,
    idleTimeoutMinutes: 30,
    lockoutEnabled: true,
    dormantAccounts: 0,
  };
  const ok = G.accessEvidence(f, now);
  assert.equal(ok.status, "satisfactory");
  assert.equal(ok.summary.privilegedMfaPct, 100);
  assert.equal(ok.summary.accessReviewAgeDays, 30);
  const bad = G.accessEvidence(
    {
      ...f,
      privilegedWithMfa: 3,
      lastAccessReviewAt: null,
      serviceAccountsOverScoped: 1,
      dormantAccounts: 3,
      idleTimeoutMinutes: 0,
    },
    now,
  );
  assert.equal(bad.status, "attention");
  assert.equal(bad.findings.length, 5);
  assert.equal(
    G.accessEvidence({ ...f, privilegedActive: 0, privilegedWithMfa: 0 }, now).summary
      .privilegedMfaPct,
    100,
  );
  assert.equal(G.snapshotHash({ a: 1 }, now), G.snapshotHash({ a: 1 }, now));
  assert.notEqual(G.snapshotHash({ a: 1 }, now), G.snapshotHash({ a: 2 }, now));
});
test("REG028/REG029: test records and evidence", () => {
  const sec = {
    family: "security",
    kind: "pentest",
    area: "Student portal and API",
    performedAt: new Date(now.getTime() - 20 * D),
    findings: { critical: 0, high: 0, medium: 2, low: 4 },
    passed: true,
    reportRef: "PT-2027-01",
  };
  assert.equal(G.testRecordProblem(sec, now), null);
  assert.match(G.testRecordProblem({ ...sec, family: "x" }, now)!, /Family/);
  assert.match(G.testRecordProblem({ ...sec, kind: "yoga" }, now)!, /Kind/);
  assert.match(G.testRecordProblem({ ...sec, area: "x" }, now)!, /what was tested/);
  assert.match(
    G.testRecordProblem({ ...sec, performedAt: new Date(now.getTime() + 5 * D) }, now)!,
    /future/,
  );
  assert.match(G.testRecordProblem({ ...sec, reportRef: "" }, now)!, /report/);
  assert.match(
    G.testRecordProblem({ ...sec, findings: { ...sec.findings, high: 1 } }, now)!,
    /cannot be recorded as passed/,
  );
  assert.match(
    G.testRecordProblem({ ...sec, findings: { ...sec.findings, low: -1 } }, now)!,
    /whole numbers/,
  );
  const ax = {
    ...sec,
    family: "accessibility",
    kind: "screen_reader",
    area: "Student dashboard",
    standard: "WCAG 2.1 AA",
  };
  assert.equal(G.testRecordProblem(ax, now), null);
  assert.match(G.testRecordProblem({ ...ax, standard: "good" }, now)!, /standard/);
  assert.equal(
    G.retestDue({ performedAt: now, kind: "pentest", passed: true }).getTime(),
    now.getTime() + 365 * D,
  );
  assert.equal(
    G.retestDue({ performedAt: now, kind: "vulnerability_scan", passed: true }).getTime(),
    now.getTime() + 90 * D,
  );
  assert.equal(
    G.retestDue({ performedAt: now, kind: "pentest", passed: false }).getTime(),
    now.getTime() + 30 * D,
  );
  const ev = G.testEvidence(
    [
      sec,
      {
        ...sec,
        kind: "vulnerability_scan",
        performedAt: new Date(now.getTime() - 120 * D),
        findings: { critical: 0, high: 0, medium: 0, low: 1 },
      },
      {
        ...sec,
        kind: "restore_test",
        passed: false,
        findings: { critical: 1, high: 0, medium: 0, low: 0 },
      },
    ],
    now,
    "security",
  );
  assert.equal(ev.tests, 3);
  assert.deepEqual(ev.overdueRetest, ["vulnerability_scan: Student portal and API"]);
  assert.deepEqual(ev.failing, ["restore_test: Student portal and API"]);
  assert.equal(ev.openFindings.critical, 1);
  assert.equal(ev.status, "attention");
  assert.equal(G.testEvidence([], now, "security").status, "no_evidence");
  assert.equal(G.testEvidence([sec], now, "security").status, "satisfactory");
  const cov = G.accessibilityCoverage([
    { area: "Sign-in page", passed: true },
    { area: "Quiz player", passed: false },
    { area: "Student dashboard", passed: true },
  ]);
  assert.deepEqual(cov.covered, ["sign-in", "student dashboard"]);
  assert.ok(cov.missing.includes("quiz"));
});
