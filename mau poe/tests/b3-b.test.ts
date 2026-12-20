import { test } from "node:test";
import assert from "node:assert/strict";
import { call, actor, throws } from "./helpers";
const stu = actor("L1", "student");
const rpl = actor("RA", "rpl_assessor");
const co = actor("C1", "programme_coordinator");
const qa = actor("Q1", "qa_officer");
const ver = actor("V1", "internal_verifier");
const adm = actor("AD", "institution_admin");
const asr = actor("A1", "internal_assessor");
test("POE-RPL-001: RPL workflow stages, eligibility and independence", () => {
  const r0 = { status: "declared", learnerId: "L1", log: [] };
  throws(() => call("POE-RPL-001", { rpl: r0, to: "evidence_gathering" }, stu), /eligibility/);
  const r1 = call(
    "POE-RPL-001",
    { rpl: r0, to: "evidence_gathering", eligibilityPassed: true },
    stu,
  );
  throws(() => call("POE-RPL-001", { rpl: r1, to: "evidence_review" }, stu), /only assessors/);
  const r2 = call("POE-RPL-001", { rpl: r1, to: "evidence_review" }, rpl);
  throws(() => call("POE-RPL-001", { rpl: r2, to: "decided" }, rpl), /cannot move/);
  const r3 = call("POE-RPL-001", { rpl: { ...r2, status: "recommendation" }, to: "decided" }, rpl);
  assert.equal(r3.status, "decided");
  throws(
    () =>
      call(
        "POE-RPL-001",
        { rpl: { ...r2, status: "recommendation", learnerId: "RA" }, to: "decided" },
        rpl,
      ),
    /own RPL/,
  );
  assert.equal(call("POE-RPL-001", { rpl: r2, to: "evidence_gathering" }, rpl).log.length, 3);
});
test("POE-RPL-003: declaration of prior learning", () => {
  const claim = Array(22).fill("word").join(" ");
  const d = {
    candidateId: "L1",
    units: [{ unitCode: "U1", claim, yearsExperience: 5 }],
    truthStatement: true,
    understandsVerification: true,
    declaredOn: "2026-10-01",
  };
  assert.deepEqual(
    call("POE-RPL-003", { declaration: d, eligibleUnitCodes: ["U1", "U2"] }, stu).claimedUnits,
    ["U1"],
  );
  const bad = call(
    "POE-RPL-003",
    {
      declaration: {
        ...d,
        truthStatement: false,
        units: [
          { unitCode: "U9", claim: "short", yearsExperience: 99 },
          { unitCode: "U9", claim, yearsExperience: 1 },
        ],
      },
      eligibleUnitCodes: ["U1"],
    },
    stu,
  );
  assert.ok(bad.problems.length >= 6);
});
test("POE-RPL-004: experience references: merged months, overlaps and referees", () => {
  const e = (employer: string, from: string, to: string | undefined, o: any = {}) => ({
    employer,
    role: "Fitter",
    from,
    to,
    referee: { name: "R", contact: "r@x.co", confirmed: true, ...o },
  });
  const r = call(
    "POE-RPL-004",
    {
      experiences: [
        e("A", "2020-01-01", "2021-12-31"),
        e("B", "2021-07-01", "2022-12-31", { confirmed: false }),
        e("C", "2024-01-01", undefined, { contact: "bad" }),
      ],
      asOf: "2026-01-01",
    },
    rpl,
  );
  assert.deepEqual(
    [r.overlaps, r.unverifiedReferees, r.problems.length],
    [[{ a: "A", b: "B" }], ["B"], 1],
  );
  assert.equal(r.totalMonths, 60);
});
test("POE-RPL-005: prior qualification documents", () => {
  const d = (id: string, o: any = {}) => ({
    id,
    kind: "certificate",
    issuer: "X",
    issuedOn: "2020-01-01",
    originalSighted: true,
    issuerVerified: true,
    relevantUnitCodes: ["U1"],
    ...o,
  });
  const r = call(
    "POE-RPL-005",
    {
      documents: [
        d("a"),
        d("b", { originalSighted: false, issuerVerified: false }),
        d("c", { expiresOn: "2025-01-01" }),
        d("d", { issuedOn: "2005-01-01", relevantUnitCodes: [] }),
      ],
      asOf: "2026-10-24",
    },
    rpl,
  );
  assert.deepEqual(
    r.map((x: any) => x.usable),
    [true, false, false, false],
  );
  assert.equal(r[1].issues.length, 2);
  assert.equal(r[3].issues.length, 2);
});
test("POE-RPL-010: practical challenge", () => {
  const c = {
    unitCode: "U1",
    taskDescription: "Install and test a single-phase socket circuit.",
    venueApproved: true,
    assessorId: "RA",
    learnerId: "L1",
    criteria: [
      { criterionId: "a", observedOutcome: "met" },
      { criterionId: "b", observedOutcome: "met" },
    ],
    durationMin: 90,
    identityConfirmed: true,
  };
  assert.equal(call("POE-RPL-010", { challenge: c }, rpl).result, "all_met");
  assert.deepEqual(
    call(
      "POE-RPL-010",
      {
        challenge: {
          ...c,
          criteria: [
            { criterionId: "a", observedOutcome: "not_met" },
            { criterionId: "b", observedOutcome: "met" },
          ],
        },
      },
      rpl,
    ).gapCriteria,
    ["a"],
  );
  assert.equal(
    call(
      "POE-RPL-010",
      { challenge: { ...c, criteria: [{ criterionId: "a", observedOutcome: "not_observed" }] } },
      rpl,
    ).result,
    "incomplete",
  );
  throws(() => call("POE-RPL-010", { challenge: { ...c, venueApproved: false } }, rpl), /approved/);
  throws(
    () => call("POE-RPL-010", { challenge: { ...c, identityConfirmed: false } }, rpl),
    /identity/,
  );
});
test("POE-RPL-011: evidence needs enough independent passing checks and no failures", () => {
  const r = call(
    "POE-RPL-011",
    {
      items: [
        {
          evidenceId: "a",
          checks: [
            { method: "original_sighted", passed: true },
            { method: "issuer_verified", passed: true },
          ],
        },
        { evidenceId: "b", checks: [{ method: "original_sighted", passed: true }] },
        {
          evidenceId: "c",
          checks: [
            { method: "original_sighted", passed: true },
            { method: "referee_confirmed", passed: false },
            { method: "issuer_verified", passed: true },
          ],
        },
      ],
    },
    rpl,
  );
  assert.deepEqual(
    r.map((x: any) => x.verified),
    [true, false, false],
  );
  assert.match(r[1].reason, /needs 2/);
  assert.match(r[2].reason, /failed: referee_confirmed/);
});
test("POE-RPL-013: RPL decision authorisation and external-assessment block", () => {
  const base = {
    rpl: {
      learnerId: "L1",
      assessorId: "RA",
      recommendedUnits: ["U1", "U2", "U3"],
      externalPendingUnits: ["U3"],
    },
    decision: {
      grantedUnits: ["U1"],
      refusedUnits: ["U2"],
      rationale: "Evidence verified and practical challenge passed for U1.",
    },
  };
  assert.equal(call("POE-RPL-013", base, co).record.decidedBy, "C1");
  throws(() => call("POE-RPL-013", base, actor("RA", "programme_coordinator")), /someone other/);
  throws(
    () =>
      call("POE-RPL-013", { ...base, decision: { ...base.decision, grantedUnits: ["U3"] } }, co),
    /external assessment is pending/,
  );
  throws(
    () =>
      call("POE-RPL-013", { ...base, decision: { ...base.decision, refusedUnits: ["U1"] } }, co),
    /both granted and refused/,
  );
  throws(
    () =>
      call("POE-RPL-013", { ...base, decision: { ...base.decision, grantedUnits: ["U9"] } }, co),
    /not recommended/,
  );
});
test("POE-RPL-015: RPL trail is hash-chained and tamper-evident", () => {
  let t: any[] = [];
  for (const s of ["declared", "evidence_review", "decided"])
    t = call(
      "POE-RPL-015",
      { op: "append", trail: t, stage: s, note: "moved to " + s + " stage" },
      rpl,
    ).trail;
  assert.equal(call("POE-RPL-015", { op: "verify", trail: t }, rpl).valid, true);
  const bad = JSON.parse(JSON.stringify(t));
  bad[1].note = "edited later on";
  assert.deepEqual(call("POE-RPL-015", { op: "verify", trail: bad }, rpl), {
    valid: false,
    brokenAt: 2,
  });
  throws(() => call("POE-RPL-015", { op: "append", trail: [], stage: "x", note: "short" }, rpl));
});
test("POE-NOT-001: portfolio-created notice uses first name and a stable dedupe key", () => {
  const r = call("POE-NOT-001", {
    portfolio: {
      id: "P1",
      learnerName: "Amina Wanjiru Otieno",
      programmeTitle: "Business Management L5",
      unitCount: 6,
      dueOn: "2027-03-01",
    },
    recipientIsLearner: true,
  });
  assert.ok(
    r.body.startsWith("Hello Amina,") &&
      r.body.includes("6 unit(s)") &&
      r.body.includes("2027-03-01"),
  );
  assert.equal(r.dedupeKey, "portfolio-created:P1");
  assert.equal(r.containsSensitive, false);
  assert.ok(
    !call("POE-NOT-001", {
      portfolio: { id: "P", learnerName: "A B", programmeTitle: "T", unitCount: 1 },
      recipientIsLearner: true,
    }).body.includes("Target"),
  );
});
test("POE-NOT-002: missing-evidence notice lists top units and skips when nothing is missing", () => {
  assert.equal(call("POE-NOT-002", { learnerFirstName: "A", missing: [] }).send, false);
  const r = call("POE-NOT-002", {
    learnerFirstName: "A",
    missing: [
      { unitCode: "U1", criteriaCount: 2 },
      { unitCode: "U2", criteriaCount: 1 },
      { unitCode: "U3", criteriaCount: 1 },
    ],
    maxUnitsListed: 2,
  });
  assert.deepEqual([r.send, r.totalMissingCriteria], [true, 4]);
  assert.ok(r.body.includes("U1 (2), U2 (1) and 1 more unit(s)"));
});
test("POE-NOT-003: deadline reminders at configured days, once each; overdue notice once", () => {
  const b = { dueOn: "2026-11-10", submitted: false };
  assert.deepEqual(
    [
      call("POE-NOT-003", { ...b, asOf: "2026-10-20" }).send,
      call("POE-NOT-003", { ...b, asOf: "2026-11-04" }).reminderDay,
      call("POE-NOT-003", { ...b, asOf: "2026-11-08" }).tone,
    ],
    [false, 7, "urgent"],
  );
  assert.equal(call("POE-NOT-003", { ...b, asOf: "2026-11-04", alreadySentDays: [7] }).send, false);
  assert.equal(call("POE-NOT-003", { ...b, asOf: "2026-11-12" }).tone, "overdue");
  assert.equal(
    call("POE-NOT-003", { ...b, asOf: "2026-11-12", alreadySentDays: [-1] }).send,
    false,
  );
  assert.equal(call("POE-NOT-003", { ...b, submitted: true, asOf: "2026-11-12" }).send, false);
});
test("POE-NOT-004: returned-evidence notice summarises without exposing feedback text", () => {
  const r = call("POE-NOT-004", {
    learnerFirstName: "A",
    returnedItems: [
      { title: "Wiring photo", comment: "confidential detail" },
      { title: "Job card", comment: "x" },
    ],
    assessorName: "Mr Otieno",
  });
  assert.equal(r.itemCount, 2);
  assert.ok(r.body.includes("Wiring photo; Job card") && !r.body.includes("confidential detail"));
});
test("POE-NOT-005: provisional views are never presented as official results", () => {
  const p = call("POE-NOT-005", {
    learnerFirstName: "A",
    status: "recommended",
    unitCode: "U1",
    outcomeLabel: "Competent",
  });
  assert.equal(p.officialResult, false);
  assert.ok(/NOT an official result/.test(p.body) && !p.body.includes("Competent"));
  const f = call("POE-NOT-005", {
    learnerFirstName: "A",
    status: "final",
    unitCode: "U1",
    outcomeLabel: "Competent",
  });
  assert.ok(f.officialResult && f.body.includes("Competent") && /appeals/.test(f.body));
});
test("POE-NOT-006: assessor assignment summary", () => {
  const r = call("POE-NOT-006", {
    assessorName: "Joy Achieng",
    portfolios: [
      { id: "a", programme: "BM5", dueOn: "2026-12-01" },
      { id: "b", programme: "ACC6", dueOn: "2026-11-15" },
      { id: "c", programme: "BM5" },
    ],
  });
  assert.deepEqual(
    [r.count, r.nearestDue, r.subject],
    [3, "2026-11-15", "3 portfolio(s) assigned to you"],
  );
  assert.ok(r.body.startsWith("Hello Joy,") && r.body.includes("BM5, ACC6"));
});
test("POE-NOT-007: submission digests are windowed, split resubmissions and deduplicated", () => {
  const s = (id: string, at: string, re = false) => ({
    portfolioId: id,
    resubmission: re,
    submittedAt: at,
  });
  const b = {
    assessorId: "A1",
    submissions: [
      s("a", "2026-10-24T09:10:00Z"),
      s("b", "2026-10-24T09:20:00Z", true),
      s("c", "2026-10-24T05:00:00Z"),
    ],
    digestWindowMin: 60,
    asOf: "2026-10-24T09:30:00Z",
    sentDigests: [] as string[],
  };
  const r = call("POE-NOT-007", b);
  assert.deepEqual([r.send, r.resubmissions, r.firstSubmissions], [true, 1, 1]);
  assert.equal(call("POE-NOT-007", { ...b, sentDigests: [r.dedupeKey] }).send, false);
  assert.equal(call("POE-NOT-007", { ...b, submissions: [] }).send, false);
});
test("POE-NOT-008: verifier sampling task notice", () => {
  const r = call("POE-NOT-008", {
    verifierName: "Peter Kamau",
    plan: { period: "Term 2", dueOn: "2026-11-30" },
    sampledPortfolios: 8,
    sampledEvidence: 40,
  });
  assert.ok(
    r.subject.includes("Term 2") &&
      r.body.includes("8 portfolio(s) and 40 evidence item(s) to verify by 2026-11-30") &&
      r.body.startsWith("Hello Peter,"),
  );
});
test("POE-NOT-010: integration failure alerts: thresholds, severity and dedupe", () => {
  const f = (i: string, c: number, t = true) => ({
    integration: i,
    at: "x",
    transient: t,
    consecutive: c,
  });
  const r = call("POE-NOT-010", {
    failures: [f("VBL", 2), f("Gradebook", 3), f("Storage", 9), f("Mail", 3, false)],
    alreadyNotified: [],
  });
  assert.deepEqual(
    r.map((x: any) => [x.integration, x.level]),
    [
      ["Gradebook", "warning"],
      ["Storage", "critical"],
      ["Mail", "critical"],
    ],
  );
  assert.deepEqual(
    call("POE-NOT-010", {
      failures: [f("Gradebook", 3)],
      alreadyNotified: ["integration:Gradebook:warn"],
    }),
    [],
  );
  assert.ok(r[0].message.includes("unaffected"));
});
test("POE-NOT-015: preferences, mandatory notices and quiet hours", () => {
  const base = {
    channel: "email",
    preferences: {},
    defaults: { email: true, in_app: true, sms: false },
    hourLocal: 10,
  };
  assert.equal(call("POE-NOT-015", { ...base, event: "evidence_returned" }).send, true);
  assert.equal(
    call("POE-NOT-015", {
      ...base,
      event: "evidence_returned",
      preferences: { evidence_returned: { email: false } },
    }).send,
    false,
  );
  assert.match(
    call("POE-NOT-015", {
      ...base,
      event: "decision_recorded",
      preferences: { decision_recorded: { email: false } },
    }).reason,
    /mandatory/,
  );
  const q = call("POE-NOT-015", {
    ...base,
    event: "evidence_returned",
    quietHours: { from: 21, to: 7 },
    hourLocal: 23,
  });
  assert.deepEqual([q.send, q.deferUntilHour], [false, 7]);
  assert.equal(
    call("POE-NOT-015", {
      ...base,
      event: "security_alert",
      quietHours: { from: 21, to: 7 },
      hourLocal: 23,
    }).send,
    true,
  );
  assert.equal(call("POE-NOT-015", { ...base, event: "x", channel: "sms" }).send, false);
});
test("POE-NOT-016: delivery status machine counts retries", () => {
  const d0 = { status: "queued", attempts: 1, history: [] };
  const d1 = call("POE-NOT-016", { delivery: d0, to: "sent" });
  const d2 = call("POE-NOT-016", { delivery: d1, to: "failed", detail: "timeout" });
  const d3 = call("POE-NOT-016", { delivery: d2, to: "queued" });
  assert.deepEqual([d3.attempts, d3.history.length], [2, 3]);
  throws(() => call("POE-NOT-016", { delivery: d0, to: "delivered" }), /cannot move/);
  throws(
    () => call("POE-NOT-016", { delivery: { ...d1, status: "delivered" }, to: "sent" }),
    /cannot move/,
  );
});
test("POE-REP-001: learner dashboard headline and next actions", () => {
  const u = (code: string, pct: number) => ({ code, coveragePct: pct, status: "s" });
  const r = call(
    "POE-REP-001",
    {
      portfolio: { state: "active", dueOn: "2026-11-04" },
      units: [u("U1", 80), u("U2", 20)],
      openReturns: 2,
      unreadFeedback: 1,
      asOf: "2026-10-24",
    },
    stu,
  );
  assert.deepEqual(
    [r.overallCoveragePct, r.daysToDue, r.unitsBehind, r.nextActions.length],
    [50, 11, ["U2"], 3],
  );
  assert.match(
    call(
      "POE-REP-001",
      {
        portfolio: { state: "returned" },
        units: [],
        openReturns: 1,
        unreadFeedback: 0,
        asOf: "2026-10-24",
      },
      stu,
    ).headline,
    /attention/,
  );
  assert.match(
    call(
      "POE-REP-001",
      {
        portfolio: { state: "submitted" },
        units: [],
        openReturns: 0,
        unreadFeedback: 0,
        asOf: "2026-10-24",
      },
      stu,
    ).headline,
    /Submitted/,
  );
  assert.deepEqual(
    call(
      "POE-REP-001",
      {
        portfolio: { state: "active" },
        units: [u("U1", 90)],
        openReturns: 0,
        unreadFeedback: 0,
        asOf: "2026-10-24",
      },
      stu,
    ).nextActions,
    ["Review readiness and submit when ready"],
  );
});
test("POE-REP-003: assessor queue prioritised by age, SLA and resubmission", () => {
  const q = (id: string, st: string, at: string, re = false, n = 3) => ({
    portfolioId: id,
    learnerLabel: "x",
    state: st,
    submittedAt: at,
    resubmission: re,
    itemsToReview: n,
  });
  const r = call(
    "POE-REP-003",
    {
      queue: [
        q("a", "submitted", "2026-10-22"),
        q("b", "under_review", "2026-10-01"),
        q("c", "submitted", "2026-10-20", true),
        q("d", "active", "2026-10-01"),
      ],
      asOf: "2026-10-24",
      slaDays: 10,
    },
    asr,
  );
  assert.deepEqual(
    [r.toReview.map((x: any) => x.portfolioId), r.counts, r.estimatedItems],
    [["b", "c", "a"], { awaiting: 2, underReview: 1, overSla: 1 }, 9],
  );
  throws(() => call("POE-REP-003", { queue: [] }, stu), /role/);
});
test("POE-REP-004: verifier dashboard attention flags", () => {
  const r = call(
    "POE-REP-004",
    {
      plan: { period: "T2", sampled: 10 },
      completed: 3,
      findings: [{ severity: "critical" }, { severity: "minor" }],
      actions: [
        { status: "open", dueOn: "2026-10-01" },
        { status: "verified_closed", dueOn: "2026-10-01" },
      ],
      asOf: "2026-10-24",
    },
    ver,
  );
  assert.deepEqual(
    [r.sampleProgressPct, r.remaining, r.actionsOverdue, r.actionsOpen, r.attention.length],
    [30, 7, 1, 1, 3],
  );
  assert.deepEqual(
    call(
      "POE-REP-004",
      {
        plan: { period: "T", sampled: 4 },
        completed: 4,
        findings: [],
        actions: [],
        asOf: "2026-10-24",
      },
      ver,
    ).attention,
    [],
  );
});
test("POE-REP-005: oversight dashboard suppresses small programmes", () => {
  const p = (programmeId: string, state: string, c: number) => ({
    programmeId,
    state,
    completenessPct: c,
  });
  const ps = [...Array(5)]
    .map(() => p("BIG", "active", 80))
    .concat([p("SMALL", "active", 10), p("SMALL", "archived", 50)]);
  const r = call(
    "POE-REP-005",
    {
      portfolios: ps,
      overdueReviews: 12,
      openAppeals: 0,
      openCorrectiveActions: 4,
      integrationStatus: "degraded",
    },
    qa,
  );
  assert.deepEqual(r.programmes, [
    { programmeId: "BIG", portfolios: 5, avgCompleteness: 80 },
    { programmeId: "SMALL", portfolios: 2, avgCompleteness: null },
  ]);
  assert.deepEqual(
    r.tiles.map((t: any) => t.severity),
    ["ok", "act", "ok", "watch", "watch"],
  );
  assert.equal(r.tiles[0].value, 6);
});
test("POE-REP-012: remediation task report", () => {
  const t = (id: string, kind: string, status: string, due: string, done?: string) => ({
    id,
    kind,
    status,
    dueOn: due,
    completedOn: done,
    assigneeId: "x",
  });
  const r = call(
    "POE-REP-012",
    {
      tasks: [
        t("1", "evidence", "open", "2026-10-01"),
        t("2", "evidence", "in_progress", "2026-12-01"),
        t("3", "knowledge", "open", "2026-10-10"),
        t("4", "evidence", "done", "2026-09-01", "2026-08-30"),
        t("5", "evidence", "done", "2026-09-01", "2026-09-05"),
      ],
      asOf: "2026-10-24",
    },
    qa,
  );
  assert.deepEqual(
    [r.open, r.overdue, r.completedOnTimePct, r.byKind.evidence, r.oldestOverdueDays],
    [3, 2, 50, { open: 2, overdue: 1 }, 23],
  );
});
test("POE-REP-013: sampling results vs plan", () => {
  const r = call(
    "POE-REP-013",
    {
      plannedPerAssessor: { A: 3, B: 2 },
      sampled: [
        { assessorId: "A", verified: true, outcomeConfirmed: true },
        { assessorId: "A", verified: true, outcomeConfirmed: false },
        { assessorId: "B", verified: false },
        { assessorId: "C", verified: true, outcomeConfirmed: true },
      ],
    },
    ver,
  );
  assert.deepEqual(
    [
      r.byAssessor.map((x: any) => [x.assessorId, x.verified, x.shortfall, x.confirmedPct]),
      r.overallConfirmedPct,
      r.assessorsBelowPlan,
    ],
    [
      [
        ["A", 2, 1, 50],
        ["B", 0, 2, null],
        ["C", 1, 0, 100],
      ],
      66.7,
      ["A", "B"],
    ],
  );
});
test("POE-REP-020: retention actions in a period and unapproved disposals", () => {
  const a = (at: string, kind: string, n: number, ap?: string) => ({
    at,
    kind,
    recordCount: n,
    approvedBy: ap,
  });
  const r = call(
    "POE-REP-020",
    {
      actions: [
        a("2026-01-05", "disposed", 10, "Q"),
        a("2026-01-06", "disposed", 4),
        a("2026-01-07", "archived", 20),
        a("2025-12-31", "archived", 99),
      ],
      from: "2026-01-01",
      to: "2026-01-31",
    },
    qa,
  );
  assert.deepEqual(
    [r.totals.disposed, r.totals.archived, r.disposalsWithoutApproval],
    [{ events: 2, records: 14 }, { events: 1, records: 20 }, 1],
  );
});
test("POE-REP-026: date range presets and validation", () => {
  const t = (o: any) => call("POE-REP-026", { asOf: "2026-10-24T12:00:00Z", ...o });
  assert.deepEqual(t({ preset: "last_7_days" }), { from: "2026-10-18", to: "2026-10-24", days: 7 });
  assert.deepEqual(t({ preset: "last_month" }), { from: "2026-09-01", to: "2026-09-30", days: 30 });
  assert.equal(t({ preset: "this_year" }).from, "2026-01-01");
  assert.equal(t({ from: "2026-01-01", to: "2026-01-31" }).days, 31);
  throws(() => t({ from: "2026-02-01", to: "2026-01-01" }), /start must not/);
  throws(() => t({ from: "2020-01-01", to: "2026-01-01" }), /too long/);
  throws(() => t({}), /preset or both/);
});
test("POE-REP-028: report audit entry hashes parameters and refuses to label provisional data official", () => {
  const b = {
    reportCode: "POE-REP-014",
    parameters: { programme: "P1", from: "2026-01-01" },
    rowCount: 20,
    includesProvisional: true,
    official: true,
  };
  const r = call("POE-REP-028", b, qa).entry;
  assert.deepEqual([r.official, r.by, r.parametersSha256.length], [false, "Q1", 64]);
  assert.equal(
    call("POE-REP-028", { ...b, parameters: { from: "2026-01-01", programme: "P1" } }, qa).entry
      .parametersSha256,
    r.parametersSha256,
  );
  assert.equal(call("POE-REP-028", { ...b, includesProvisional: false }, qa).entry.official, true);
});
test("POE-ADM-004: evidence type configuration rules", () => {
  const t = (o: any = {}) => ({
    key: "photo",
    label: "Photo",
    acceptedMimes: ["image/jpeg"],
    maxMB: 20,
    requiresDescription: true,
    requiresAltText: true,
    ...o,
  });
  assert.equal(
    call(
      "POE-ADM-004",
      {
        types: [
          t(),
          t({
            key: "video",
            acceptedMimes: ["video/mp4"],
            requiresAltText: false,
            requiresTranscript: true,
          }),
        ],
      },
      adm,
    ).valid,
    true,
  );
  assert.ok(
    call(
      "POE-ADM-004",
      {
        types: [
          t({ requiresAltText: false }),
          t({ key: "Bad Key", acceptedMimes: ["nonsense"], maxMB: 0 }),
          t({ key: "aud", acceptedMimes: ["audio/mpeg"], requiresAltText: false }),
        ],
      },
      adm,
    ).problems.length >= 5,
  );
});
test("POE-ADM-005: file policy blocks dangerous types and flags weak settings", () => {
  const p = (o: any = {}) => ({
    maxBytes: 100 * 1024 * 1024,
    allowed: { "application/pdf": ["pdf"] },
    scanRequired: true,
    quotaPerLearnerMB: 500,
    ...o,
  });
  assert.deepEqual(call("POE-ADM-005", { policy: p() }, adm), {
    valid: true,
    problems: [],
    warnings: [],
  });
  const bad = call(
    "POE-ADM-005",
    {
      policy: p({
        allowed: { "text/html": ["html"], "application/pdf": ["PDF!"] },
        quotaPerLearnerMB: 1,
        scanRequired: false,
      }),
    },
    adm,
  );
  assert.equal(bad.problems.length, 3);
  assert.equal(bad.warnings.length, 1);
  assert.equal(
    call("POE-ADM-005", { policy: p({ maxBytes: 2 * 1024 ** 3, quotaPerLearnerMB: 4096 }) }, adm)
      .warnings.length,
    1,
  );
});
test("POE-ADM-006: outcome vocabularies must be sourced and cover competent / not yet competent", () => {
  const v = (o: any = {}) => ({
    id: "v",
    bodyId: "B",
    version: "1",
    outcomes: [
      { value: "competent", label: "Competent", competent: true, final: true },
      { value: "not_yet_competent", label: "Not yet competent", competent: false, final: true },
    ],
    sourceReference: "doc-1",
    ...o,
  });
  assert.deepEqual(call("POE-ADM-006", { vocabulary: v() }, qa), {
    valid: true,
    problems: [],
    status: "unverified",
  });
  assert.equal(call("POE-ADM-006", { vocabulary: v({ verifiedBy: "X" }) }, qa).status, "verified");
  assert.ok(
    call(
      "POE-ADM-006",
      {
        vocabulary: v({
          sourceReference: "",
          outcomes: [{ value: "Pass", label: "", competent: true, final: true }],
        }),
      },
      qa,
    ).problems.length >= 4,
  );
});
test("POE-ADM-007: approval workflows: reachable, no dead ends, valid separation references", () => {
  const w = {
    id: "w",
    start: "a",
    terminal: ["c"],
    steps: [
      { id: "a", role: "assessor", next: ["b"] },
      { id: "b", role: "verifier", next: ["c", "a"], requiresDifferentPersonFrom: ["a"] },
      { id: "c", role: "registrar", next: [] },
    ],
  };
  assert.equal(call("POE-ADM-007", { workflow: w }, adm).valid, true);
  const bad = call(
    "POE-ADM-007",
    {
      workflow: {
        ...w,
        steps: [
          ...w.steps,
          { id: "d", role: "x", next: [] },
          { id: "e", role: "y", next: ["zzz"], requiresDifferentPersonFrom: ["e"] },
        ],
      },
    },
    adm,
  );
  assert.deepEqual([bad.valid, bad.unreachable.sort(), bad.deadEnds], [false, ["d", "e"], ["d"]]);
});
test("POE-ADM-008: deadline configuration", () => {
  const c = (o: any = {}) => ({
    reviewSlaDays: 10,
    remediationDays: { minor: 60, major: 30, critical: 7 },
    appealWindowDays: 14,
    resubmissionLimit: 3,
    reminderDays: [14, 7, 3, 1],
    extensionMaxDays: 30,
    ...o,
  });
  assert.equal(call("POE-ADM-008", { config: c() }, adm).valid, true);
  assert.ok(
    call(
      "POE-ADM-008",
      {
        config: c({
          reviewSlaDays: 0,
          remediationDays: { minor: 7, major: 30, critical: 60 },
          appealWindowDays: 2,
          reminderDays: [1, 7],
        }),
      },
      adm,
    ).problems.length >= 4,
  );
});
test("POE-ADM-009: sampling rule configuration and effective new-assessor rate", () => {
  const r = (o: any = {}) => ({
    baseRatePct: 20,
    minPerAssessor: 2,
    newAssessorBoostPct: 30,
    maxRatePct: 40,
    stratifyBy: ["assessor", "unit"],
    reproducibleSeed: true,
    ...o,
  });
  const ok = call("POE-ADM-009", { rules: r() }, qa);
  assert.deepEqual([ok.valid, ok.effectiveNewAssessorRate], [true, 40]);
  assert.ok(
    call(
      "POE-ADM-009",
      { rules: r({ stratifyBy: ["unit"], reproducibleSeed: false, maxRatePct: 10 }) },
      qa,
    ).problems.length >= 3,
  );
});
test("POE-ADM-010: retention policy configuration", () => {
  const p = (rc: string, o: any = {}) => ({
    id: rc,
    recordClass: rc,
    retentionYears: 7,
    basis: "Per institutional policy IP-12",
    disposalApprovalRoles: ["registrar"],
    legalHoldOverrides: true,
    sourceReference: "IP-12",
    ...o,
  });
  assert.equal(call("POE-ADM-010", { policy: [p("portfolio"), p("audit_log")] }, adm).valid, true);
  assert.ok(
    call(
      "POE-ADM-010",
      {
        policy: [
          p("portfolio"),
          p("portfolio", {
            retentionYears: 0,
            basis: "x",
            sourceReference: "",
            disposalApprovalRoles: [],
            legalHoldOverrides: false,
          }),
        ],
      },
      adm,
    ).problems.length === 5,
  );
});
test("POE-ADM-016: quality checklist configuration covers all four dimensions", () => {
  const i = (id: string, dimension: string, mandatory = false) => ({
    id,
    dimension,
    text: "Check the item thoroughly",
    mandatory,
    weight: 1,
  });
  const c = {
    id: "c",
    version: 1,
    items: [
      i("1", "authenticity", true),
      i("2", "validity"),
      i("3", "currency"),
      i("4", "sufficiency"),
    ],
    passMarkPct: 80,
  };
  assert.equal(call("POE-ADM-016", { checklist: c }, qa).valid, true);
  const bad = call(
    "POE-ADM-016",
    { checklist: { ...c, items: [i("1", "authenticity"), i("1", "validity")], passMarkPct: 0 } },
    qa,
  );
  assert.ok(bad.problems.length >= 5);
  assert.deepEqual(bad.dimensionsCovered, ["authenticity", "validity"]);
});
test("POE-ADM-023: data-quality diagnostics", () => {
  const p = (id: string, o: any = {}) => ({
    id,
    learnerId: "L" + id,
    state: "active",
    curriculumVersion: "v1",
    unitCount: 3,
    ...o,
  });
  const e = (id: string, o: any = {}) => ({
    id,
    portfolioId: "1",
    status: "submitted",
    criterionCount: 1,
    hasHash: true,
    ...o,
  });
  const r = call(
    "POE-ADM-023",
    {
      portfolios: [
        p("1"),
        p("2", { unitCount: 0 }),
        p("3", { curriculumVersion: "v9" }),
        p("4", { state: "under_review" }),
      ],
      evidence: [
        e("a"),
        e("b", { portfolioId: "zzz" }),
        e("c", { hasHash: false }),
        e("d", { criterionCount: 0 }),
        e("f", { isImage: true, hasAlt: false }),
      ],
      knownCurriculumVersions: ["v1"],
    },
    adm,
  );
  const k = Object.fromEntries(r.issues.map((x: any) => [x.kind, x.ids]));
  assert.deepEqual(
    [
      k.portfolio_without_units,
      k.unknown_curriculum_version,
      k.under_review_without_assessor,
      k.orphan_evidence,
      k.submitted_evidence_without_hash,
      k.submitted_evidence_unmapped,
      k.image_without_alt_text,
    ],
    [["2"], ["3"], ["4"], ["b"], ["c"], ["d"], ["f"]],
  );
  assert.equal(r.healthScorePct, 22.2);
  assert.equal(
    call(
      "POE-ADM-023",
      { portfolios: [p("1")], evidence: [e("a")], knownCurriculumVersions: ["v1"] },
      adm,
    ).healthScorePct,
    100,
  );
});
