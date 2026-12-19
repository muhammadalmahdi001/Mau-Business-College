import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../src/lib/a36-sec-rules.ts";

const now = new Date("2026-12-20T09:00:00Z");
const DAY = 86_400_000;
const d = (n: number) => new Date(now.getTime() + n * DAY);
test("SEC021: key rotation schedule", () => {
  assert.equal(
    R.keyProblem({ name: "JWT_SECRET", purpose: "Signs tokens", rotateEveryDays: 90 }),
    null,
  );
  assert.match(
    R.keyProblem({ name: "jwt secret", purpose: "Signs tokens", rotateEveryDays: 90 })!,
    /environment variable/,
  );
  assert.match(
    R.keyProblem({ name: "JWT_SECRET", purpose: "x", rotateEveryDays: 90 })!,
    /protects/,
  );
  assert.match(
    R.keyProblem({ name: "JWT_SECRET", purpose: "Signs tokens", rotateEveryDays: 3 })!,
    /7 to 730/,
  );
  assert.equal(R.nextRotation(now, 30).getTime(), d(30).getTime());
  assert.equal(R.keyState(d(40), now), "ok");
  assert.equal(R.keyState(d(10), now), "due_soon");
  assert.equal(R.keyState(d(-1), now), "overdue");
  assert.match(R.rotatedProblem(d(-5), d(1), now)!, /future/);
  assert.match(R.rotatedProblem(d(-5), d(-6), now)!, /not later/);
  assert.equal(R.rotatedProblem(d(-5), d(-1), now), null);
});
test("SEC031/032/033: scanner parsers", () => {
  const npm = {
    vulnerabilities: {
      lodash: {
        name: "lodash",
        severity: "high",
        via: [
          {
            title: "Prototype pollution",
            url: "https://ghsa/x",
            range: "<4.17.21",
            cvss: { score: 7.4 },
          },
        ],
        fixAvailable: true,
      },
      minimist: { severity: "moderate", via: ["lodash"] },
      ignore: { severity: "info", via: [] },
    },
  };
  const a = R.parseNpmAudit(npm);
  assert.equal(a.length, 2);
  assert.equal(a[0].cvss, 7.4);
  assert.equal(a[0].component, "lodash <4.17.21");
  assert.equal(a[1].severity, "medium");
  assert.deepEqual(R.parseNpmAudit({}), []);
  const sarif = {
    runs: [
      {
        results: [
          {
            ruleId: "js/sql-injection",
            level: "error",
            message: { text: "SQL built from user input" },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: "src/a.ts" },
                  region: { startLine: 12 },
                },
              },
            ],
          },
          { ruleId: "x", level: "note", message: { text: "style" } },
        ],
      },
    ],
  };
  const s = R.parseSarif(sarif);
  assert.equal(s[0].severity, "high");
  assert.equal(s[0].component, "src/a.ts:12");
  assert.equal(s[1].severity, "low");
  assert.deepEqual(R.parseSarif(null), []);
  const zap = {
    site: [
      {
        "@name": "https://x.test",
        alerts: [
          {
            name: "XSS",
            riskcode: "3",
            desc: "<p>bad</p>",
            instances: [{ uri: "https://x.test/a" }],
          },
          { name: "Banner", riskcode: "0" },
          { name: "Cookie flag", riskcode: "1" },
        ],
      },
    ],
  };
  const z = R.parseZap(zap);
  assert.equal(z.length, 2);
  assert.equal(z[0].description, "bad");
  assert.equal(z[0].component, "https://x.test/a");
  assert.equal(z[1].severity, "low");
  assert.equal(R.dedupe([...a, ...a]).length, 2);
  assert.match(R.reportProblem(" ")!, /Paste/);
  assert.equal(R.reportProblem("{}"), null);
  assert.notEqual(R.sha256("a"), R.sha256("b"));
});
test("SEC034: pen-test lifecycle", () => {
  const p = {
    title: "Annual pen test",
    vendor: "SecureCo",
    scope: "Public site and API, not the Moodle server",
    startsOn: d(7),
    endsOn: d(21),
  };
  assert.equal(R.penProblem(p, now), null);
  assert.match(R.penProblem({ ...p, scope: "short" }, now)!, /scope/i);
  assert.match(R.penProblem({ ...p, endsOn: d(1) }, now)!, /before/);
  assert.match(R.penProblem({ ...p, endsOn: d(200) }, now)!, /90 days/);
  assert.match(R.penProblem({ ...p, startsOn: d(-5), endsOn: d(1) }, now)!, /past/);
  assert.equal(R.penTransition("planned", "in_progress", 0), null);
  assert.match(R.penTransition("planned", "closed", 0)!, /can't go/);
  assert.match(R.penTransition("reported", "closed", 2)!, /2 finding/);
  assert.equal(R.penTransition("reported", "closed", 0), null);
  assert.equal(R.retestDue(now).getTime(), d(60).getTime());
});
test("SEC035: backup protection gaps", () => {
  assert.equal(
    R.backupProblem(
      { name: "nightly", takenAt: d(-1), location: "s3://b", sha256: "a".repeat(64) },
      now,
    ),
    null,
  );
  assert.match(
    R.backupProblem({ name: "nightly", takenAt: d(-1), location: "s3://b", sha256: "xyz" }, now)!,
    /SHA-256/,
  );
  assert.match(
    R.backupProblem(
      { name: "nightly", takenAt: d(1), location: "s3://b", sha256: "a".repeat(64) },
      now,
    )!,
    /future/,
  );
  assert.deepEqual(
    R.protectionGaps(
      { takenAt: d(-0.5), encrypted: true, offsite: true, verifiedChecksum: true },
      now,
    ),
    [],
  );
  const g = R.protectionGaps(
    { takenAt: d(-3), encrypted: false, offsite: false, verifiedChecksum: null },
    now,
  );
  assert.equal(g.length, 4);
  assert.ok(
    R.protectionGaps(
      { takenAt: now, encrypted: true, offsite: true, verifiedChecksum: false },
      now,
    )[0].includes("MISMATCH"),
  );
  assert.equal(R.checksumMatches("ABC", " abc "), true);
});
test("SEC045: privacy-impact scoring and decision", () => {
  const rs = [
    { risk: "Unauthorised access to grades", likelihood: 2, impact: 5, mitigation: "Role checks" },
    { risk: "Over-retention of ID scans", likelihood: 3, impact: 3 },
  ];
  assert.equal(R.riskProblems(rs), null);
  assert.match(R.riskProblems([])!, /at least one/);
  assert.match(R.riskProblems([{ risk: "x", likelihood: 2, impact: 2 }])!, /sentence/);
  assert.match(R.riskProblems([{ risk: "A real risk here", likelihood: 6, impact: 2 }])!, /1 to 5/);
  assert.equal(R.riskScore(rs), 10);
  assert.equal(R.riskLevel(10, false), "medium");
  assert.equal(R.riskLevel(10, true), "high");
  assert.equal(R.riskLevel(15, false), "high");
  assert.equal(R.riskLevel(4, false), "low");
  assert.equal(R.unmitigated(rs).length, 1);
  assert.match(
    R.piaProblem({
      title: "x",
      systemName: "LMS",
      purpose: "p".repeat(25),
      dataCategories: ["names"],
    })!,
    /title/,
  );
  assert.equal(
    R.piaProblem({
      title: "Proctoring tool",
      systemName: "LMS",
      purpose: "p".repeat(25),
      dataCategories: ["video"],
    }),
    null,
  );
  const p = { status: "submitted", level: "high", submittedById: "a", unmitigated: 1 };
  assert.match(R.piaDecisionProblem(p, "approved", "b", "Looks fine to me")!, /unmitigated/);
  assert.equal(R.piaDecisionProblem(p, "rejected", "b", "Add mitigations first"), null);
  assert.match(
    R.piaDecisionProblem(p, "rejected", "a", "Add mitigations first")!,
    /other than the author/,
  );
  assert.match(
    R.piaDecisionProblem({ ...p, status: "draft" }, "rejected", "b", "Add mitigations first")!,
    /submitted/,
  );
});
test("SEC046: breach notices", () => {
  const inc = { affectsPersonalData: true, status: "triaged" };
  const long = "x".repeat(60);
  assert.equal(R.breachNoticeProblem(inc, "regulator", long), null);
  assert.match(
    R.breachNoticeProblem({ ...inc, affectsPersonalData: false }, "regulator", long)!,
    /personal data/,
  );
  assert.match(R.breachNoticeProblem({ ...inc, status: "reported" }, "regulator", long)!, /Triage/);
  assert.match(R.breachNoticeProblem(inc, "press", long)!, /Audience/);
  assert.match(R.breachNoticeProblem(inc, "regulator", "short")!, /50/);
  const t = R.regulatorText(
    {
      ref: "INC-2026-0001",
      title: "Mis-sent results",
      description: "Results e-mailed to the wrong list.",
      category: "data_exposure",
      severity: "high",
      detectedAt: now,
      containedAt: null,
      rootCause: null,
    },
    12,
    "Measur",
  );
  assert.match(t, /Data Protection Act, 2019/);
  assert.match(t, /People affected: 12/);
  assert.match(t, /under investigation/);
  assert.match(R.subjectText("Mis-sent results"), /Mis-sent results/);
  assert.match(
    R.noticeApproveProblem({ status: "draft", draftedById: "a" }, "a")!,
    /second person/,
  );
  assert.equal(R.noticeApproveProblem({ status: "draft", draftedById: "a" }, "b"), null);
  assert.match(
    R.noticeSendProblem({ status: "draft", draftedById: "a", approvedById: null }, "b")!,
    /approve/,
  );
  assert.equal(
    R.noticeSendProblem({ status: "approved", draftedById: "a", approvedById: "b" }, "b"),
    null,
  );
  assert.match(
    R.noticeSendProblem({ status: "sent", draftedById: "a", approvedById: "b" }, "b")!,
    /already/,
  );
  assert.equal(R.hoursToDeadline(new Date(now.getTime() + 10 * 3_600_000), now), 10);
  assert.equal(R.hoursToDeadline(null, now), null);
});
test("SEC047/048: processors and cross-border transfers", () => {
  const p = {
    name: "Africa's Talking",
    service: "SMS delivery for notices",
    dataCategories: ["phone numbers"],
    country: "Kenya",
    riskTier: "medium",
    contactEmail: "dpo@at.test",
  };
  assert.equal(R.processorProblem(p), null);
  assert.match(R.processorProblem({ ...p, dataCategories: [] })!, /personal data/);
  assert.match(R.processorProblem({ ...p, riskTier: "huge" })!, /tier/);
  assert.match(R.processorProblem({ ...p, contactEmail: "nope" })!, /e-mail/);
  assert.equal(R.dpaState(null, null, now), "missing");
  assert.equal(R.dpaState(d(-100), d(-1), now), "expired");
  assert.equal(R.dpaState(d(-100), d(30), now), "expiring");
  assert.equal(R.dpaState(d(-100), d(300), now), "valid");
  assert.equal(R.dpaState(d(-100), null, now), "valid");
  assert.match(R.dpaProblem(d(1), null, now)!, /future/);
  assert.match(R.dpaProblem(d(-5), d(-6), now)!, /after/);
  assert.equal(R.reviewDue(null, 365, d(-400), now), true);
  assert.equal(R.reviewDue(d(-10), 365, d(-400), now), false);
  assert.match(
    R.transferProblem({ country: "kenya", mechanism: "consent", safeguards: "s".repeat(25) })!,
    /stays in Kenya/,
  );
  assert.match(
    R.transferProblem({ country: "Ireland", mechanism: "magic", safeguards: "s".repeat(25) })!,
    /Mechanism/,
  );
  assert.match(
    R.transferProblem({ country: "Ireland", mechanism: "standard_clauses", safeguards: "short" })!,
    /safeguards/,
  );
  assert.equal(
    R.transferProblem({
      country: "Ireland",
      mechanism: "standard_clauses",
      safeguards: "Encryption in transit and at rest, SCCs signed",
    }),
    null,
  );
  const t = { status: "pending", requestedById: "a", mechanism: "standard_clauses" };
  assert.equal(R.transferDecisionProblem(t, true, "b", "Safeguards are adequate", "valid"), null);
  assert.match(
    R.transferDecisionProblem(t, true, "a", "Safeguards are adequate", "valid")!,
    /other than the requester/,
  );
  assert.match(
    R.transferDecisionProblem(t, true, "b", "Safeguards are adequate", "missing")!,
    /agreement/,
  );
  assert.match(
    R.transferDecisionProblem(
      { ...t, mechanism: "none" },
      true,
      "b",
      "Safeguards are adequate",
      "valid",
    )!,
    /no legal mechanism/,
  );
  assert.equal(
    R.transferDecisionProblem(
      { ...t, mechanism: "none" },
      false,
      "b",
      "No legal basis for this",
      "missing",
    ),
    null,
  );
  assert.equal(R.transferExpiry(now).getTime(), d(365).getTime());
});
test("SEC059: RPO/RTO objectives", () => {
  assert.equal(
    R.objectiveProblem({
      systemName: "LMS database",
      tier: "critical",
      rpoMinutes: 30,
      rtoMinutes: 120,
    }),
    null,
  );
  assert.match(
    R.objectiveProblem({
      systemName: "LMS database",
      tier: "critical",
      rpoMinutes: 600,
      rtoMinutes: 120,
    })!,
    /data loss/,
  );
  assert.match(
    R.objectiveProblem({
      systemName: "LMS database",
      tier: "critical",
      rpoMinutes: 30,
      rtoMinutes: 600,
    })!,
    /recover/,
  );
  assert.match(
    R.objectiveProblem({ systemName: "LMS", tier: "gold", rpoMinutes: 30, rtoMinutes: 60 })!,
    /Tier/,
  );
  assert.match(
    R.objectiveProblem({ systemName: "LMS", tier: "low", rpoMinutes: 0, rtoMinutes: 60 })!,
    /whole minutes/,
  );
  const o = { rpoMinutes: 60, rtoMinutes: 240 };
  assert.deepEqual(R.objectiveStatus(o, { backupAgeMinutes: 30, restoreMinutes: 100 }), {
    status: "meets",
    reasons: [],
  });
  assert.equal(
    R.objectiveStatus(o, { backupAgeMinutes: 90, restoreMinutes: 100 }).status,
    "misses",
  );
  assert.equal(
    R.objectiveStatus(o, { backupAgeMinutes: 30, restoreMinutes: 300 }).status,
    "misses",
  );
  assert.equal(
    R.objectiveStatus(o, { backupAgeMinutes: null, restoreMinutes: 100 }).status,
    "unproven",
  );
  assert.equal(
    R.objectiveStatus(o, { backupAgeMinutes: 30, restoreMinutes: null }).reasons[0],
    "no passing restore test",
  );
});
