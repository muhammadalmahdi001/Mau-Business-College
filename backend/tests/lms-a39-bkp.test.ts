import test from "node:test";
import assert from "node:assert/strict";
import * as r from "../src/lib/a39-bkp-rules.ts";

const d = (s: string) => new Date(s);
const now = d("2027-03-01T12:00:00Z");

test("BKP001-003 job validation and due logic", () => {
  assert.equal(
    r.jobProblem({
      kind: "db",
      name: "nightly",
      everyMinutes: 1440,
      target: "s3://b",
      retainDays: 30,
    }),
    null,
  );
  assert.match(
    r.jobProblem({
      kind: "x",
      name: "nightly",
      everyMinutes: 60,
      target: "s3://b",
      retainDays: 30,
    })!,
    /Kind/,
  );
  assert.match(
    r.jobProblem({
      kind: "db",
      name: "nightly",
      everyMinutes: 5,
      target: "s3://b",
      retainDays: 30,
    })!,
    /15 minutes/,
  );
  assert.match(
    r.jobProblem({ kind: "db", name: "ab", everyMinutes: 60, target: "s3://b", retainDays: 30 })!,
    /Name/,
  );
  assert.equal(r.jobDue({ enabled: true, everyMinutes: 60, lastRunAt: null }, now), true);
  assert.equal(r.jobDue({ enabled: false, everyMinutes: 60, lastRunAt: null }, now), false);
  assert.equal(
    r.jobDue({ enabled: true, everyMinutes: 60, lastRunAt: d("2027-03-01T11:30:00Z") }, now),
    false,
  );
  assert.equal(
    r.jobDue({ enabled: true, everyMinutes: 60, lastRunAt: d("2027-03-01T10:59:00Z") }, now),
    true,
  );
});

test("BKP003 stable json, redaction, diff", () => {
  assert.equal(
    r.stableJson({ b: 1, a: [2, { d: 1, c: 2 }] }),
    r.stableJson({ a: [2, { c: 2, d: 1 }], b: 1 }),
  );
  const red = r.redactSecrets({ smtpPassword: "x", nested: { apiKey: "y", ok: 1 } }) as {
    smtpPassword: string;
    nested: { apiKey: string; ok: number };
  };
  assert.equal(red.smtpPassword, "[redacted]");
  assert.equal(red.nested.apiKey, "[redacted]");
  assert.equal(red.nested.ok, 1);
  assert.deepEqual(r.configDiff({ a: 1, b: 2, c: 3 }, { a: 1, b: 5, d: 4 }), [
    { key: "b", change: "changed" },
    { key: "c", change: "removed" },
    { key: "d", change: "added" },
  ]);
});

test("BKP004 encryption gaps", () => {
  assert.match(r.encryptionGap({ encrypted: false, keyVersion: null }, 2)!, /without encryption/);
  assert.match(r.encryptionGap({ encrypted: true, keyVersion: null }, 2)!, /not recorded/);
  assert.match(r.encryptionGap({ encrypted: true, keyVersion: 1 }, 2)!, /active key is v2/);
  assert.equal(r.encryptionGap({ encrypted: true, keyVersion: 2 }, 2), null);
});

test("BKP005 location masking", () => {
  assert.equal(r.maskLocation("s3://bucket/path/x", "ICT_ADMIN"), "s3://bucket/path/x");
  assert.equal(r.maskLocation("s3://bucket/path/x", "AUDITOR"), "s3://…/");
  assert.ok(!r.maskLocation("/var/backups/db.sql", "AUDITOR").includes("var"));
});

test("BKP006 retention never removes the newest copies", () => {
  const mk = (id: string, days: number, kind = "db") => ({
    id,
    kind,
    status: "success",
    startedAt: new Date(now.getTime() - days * 86_400_000),
  });
  const runs = [
    mk("a", 1),
    mk("b", 40),
    mk("c", 50),
    mk("d", 60),
    mk("e", 70),
    mk("f", 80, "files"),
  ];
  const out = r.expiredRuns(runs, { db: 30, files: 30 }, now, 3).map((x) => x.id);
  assert.deepEqual(out.sort(), ["d", "e"]);
  assert.deepEqual(r.expiredRuns(runs, {}, now), []);
});

test("BKP007 checksum compare", () => {
  const h = "a".repeat(64);
  assert.equal(r.sameChecksum(h, h.toUpperCase()), true);
  assert.equal(r.sameChecksum(h, "b".repeat(64)), false);
  assert.equal(r.sameChecksum(null, h), false);
  assert.equal(r.sameChecksum("zzz", "zzz"), false);
});

test("BKP008 drill state", () => {
  assert.equal(r.drillState(d("2027-02-27T12:00:00Z"), now).state, "overdue");
  assert.equal(r.drillState(d("2027-03-10T12:00:00Z"), now).state, "due_soon");
  assert.equal(r.drillState(d("2027-06-10T12:00:00Z"), now).state, "scheduled");
  assert.match(r.drillProblem({ area: "db", everyDays: 90 })!, /Name the area/);
  assert.match(r.drillProblem({ area: "database", everyDays: 3 })!, /7 to 400/);
});

test("BKP009 point in time window", () => {
  const bases = [d("2027-02-27T02:00:00Z"), d("2027-02-28T02:00:00Z")];
  const w = r.recoverableWindow(
    { enabled: true, windowHours: 168, lastArchivedAt: d("2027-03-01T11:55:00Z") },
    bases,
    now,
  )!;
  assert.equal(w.from.toISOString(), "2027-02-27T02:00:00.000Z");
  assert.equal(w.to.toISOString(), "2027-03-01T11:55:00.000Z");
  assert.equal(r.canRecoverTo(w, d("2027-03-01T08:00:00Z")), true);
  assert.equal(r.canRecoverTo(w, d("2027-02-26T08:00:00Z")), false);
  assert.equal(r.canRecoverTo(w, d("2027-03-01T11:59:00Z")), false);
  assert.equal(
    r.recoverableWindow({ enabled: false, windowHours: 168, lastArchivedAt: now }, bases, now),
    null,
  );
  assert.equal(
    r.recoverableWindow({ enabled: true, windowHours: 168, lastArchivedAt: null }, bases, now),
    null,
  );
  const short = r.recoverableWindow(
    { enabled: true, windowHours: 24, lastArchivedAt: d("2027-03-01T11:55:00Z") },
    bases,
    now,
  )!;
  assert.equal(short.from.toISOString(), "2027-02-28T12:00:00.000Z");
  assert.match(r.pitrProblem({ windowHours: 0 })!, /window/);
  assert.equal(r.pitrProblem({ windowHours: 72 }), null);
});

test("BKP010 procedures", () => {
  const step = { instruction: "Restore the latest database dump", owner: "ICT", maxMinutes: 30 };
  assert.equal(
    r.procedureProblem({
      scenario: "ransomware",
      title: "Ransomware response",
      steps: [step, step, step],
    }),
    null,
  );
  assert.match(
    r.procedureProblem({ scenario: "flood", title: "Flood response", steps: [step, step, step] })!,
    /Scenario/,
  );
  assert.match(
    r.procedureProblem({ scenario: "ransomware", title: "Ransomware response", steps: [step] })!,
    /three steps/,
  );
  assert.match(
    r.procedureProblem({
      scenario: "ransomware",
      title: "Ransomware response",
      steps: [step, step, { ...step, maxMinutes: 0 }],
    })!,
    /time limit/,
  );
  assert.equal(r.procedureMinutes([step, step]), 60);
  assert.deepEqual(r.missingScenarios(["ransomware", "database_loss"]), [
    "file_storage_loss",
    "hosting_outage",
    "credential_compromise",
  ]);
});

test("BKP011/012 targets", () => {
  assert.equal(r.targetProblem({ service: "LMS", tier: 1, rtoMinutes: 120, rpoMinutes: 30 }), null);
  assert.match(
    r.targetProblem({ service: "LMS", tier: 1, rtoMinutes: 600, rpoMinutes: 30 })!,
    /4 hours/,
  );
  assert.match(
    r.targetProblem({ service: "LMS", tier: 1, rtoMinutes: 60, rpoMinutes: 600 })!,
    /60 minutes/,
  );
  assert.match(
    r.targetProblem({ service: "LMS", tier: 4, rtoMinutes: 60, rpoMinutes: 6 })!,
    /Tier/,
  );
  assert.equal(r.rtoMet(120, 90), true);
  assert.equal(r.rtoMet(120, 150), false);
  assert.equal(r.rtoMet(120, null), null);
  assert.equal(r.rpoMet(60, 45), true);
  assert.equal(r.rpoMet(60, 90), false);
  assert.equal(r.rpoMet(60, null), false);
});

test("BKP013 checklist ticks", () => {
  let t = r.newTicks(["declare", "assess", "restore"]);
  assert.equal(r.nextStep(t), "declare");
  assert.equal(r.progressPct(t), 0);
  t = r.tickStep(t, "declare", "u1", now, "called");
  assert.equal(r.progressPct(t), 33);
  assert.equal(r.nextStep(t), "assess");
  const again = r.tickStep(t, "declare", "u2", d("2027-03-02T00:00:00Z"));
  assert.equal(again[0].doneBy, "u1");
  assert.throws(() => r.tickStep(t, "nope", "u", now));
  assert.equal(r.exerciseMinutes(now, d("2027-03-01T13:30:00Z")), 90);
  assert.equal(r.exerciseMinutes(now, now), 1);
});

test("BKP014 escalation", () => {
  const routes = [
    { severity: "critical", role: "ICT_ADMIN", level: 0, escalateAfterMinutes: 30 },
    { severity: "critical", role: "PRINCIPAL", level: 1, escalateAfterMinutes: 60 },
    { severity: "warning", role: "ICT_ADMIN", level: 0, escalateAfterMinutes: 60 },
  ];
  const open = d("2027-03-01T10:00:00Z");
  assert.deepEqual(r.rolesToAlert(routes, "critical", open, d("2027-03-01T10:05:00Z")), [
    "ICT_ADMIN",
  ]);
  assert.deepEqual(r.rolesToAlert(routes, "critical", open, d("2027-03-01T10:31:00Z")), [
    "ICT_ADMIN",
    "PRINCIPAL",
  ]);
  assert.deepEqual(r.rolesToAlert(routes, "warning", open, d("2027-03-01T12:00:00Z")), [
    "ICT_ADMIN",
  ]);
  assert.match(
    r.routeProblem({ severity: "x", role: "ICT", level: 0, escalateAfterMinutes: 30 })!,
    /Severity/,
  );
  assert.match(
    r.routeProblem({ severity: "critical", role: "ICT", level: 9, escalateAfterMinutes: 30 })!,
    /Level/,
  );
});

test("BKP015 history filter", () => {
  const run = { kind: "db", status: "success", startedAt: now };
  assert.equal(r.matchesHistory(run, {}), true);
  assert.equal(r.matchesHistory(run, { kind: "files" }), false);
  assert.equal(r.matchesHistory(run, { from: d("2027-03-02T00:00:00Z") }), false);
  assert.equal(r.matchesHistory(run, { to: d("2027-03-02T00:00:00Z"), status: "success" }), true);
});

test("BKP016 csv is safe", () => {
  assert.equal(r.csvCell("=SUM(A1)"), "'=SUM(A1)");
  assert.equal(
    r.toCsv(
      ["a", "b"],
      [
        ["x,y", 'q"r'],
        [null, 3],
      ],
    ),
    'a,b\n"x,y","q""r"\n,3',
  );
  assert.ok(r.DR_AUDIT_ACTIONS.includes("DR_PLAN_APPROVED"));
});

test("BKP017 dependencies", () => {
  const ok = {
    name: "Hosting",
    kind: "hosting",
    impact: "Whole platform offline",
    fallback: "Restore to standby provider",
    tier: 1,
  };
  assert.equal(r.dependencyProblem(ok), null);
  assert.match(r.dependencyProblem({ ...ok, fallback: "" })!, /fallback/);
  assert.match(r.dependencyProblem({ ...ok, kind: "coffee" })!, /Kind/);
  assert.deepEqual(
    r.dependenciesWithoutFallback([
      { name: "A", tier: 1, fallback: "", active: true },
      { name: "B", tier: 3, fallback: "", active: true },
      { name: "C", tier: 2, fallback: "use backup mail relay", active: true },
      { name: "D", tier: 1, fallback: "", active: false },
    ]),
    ["A"],
  );
});

test("BKP018 failover readiness", () => {
  const base = {
    planApproved: true,
    lastGoodBackupAgeMinutes: 100,
    rpoMinutes: 1440,
    lastDrillPassedAt: d("2027-01-01T00:00:00Z"),
    dependenciesWithoutFallback: [],
    missingScenarios: [],
    encryptedLatest: true,
  };
  const good = r.readiness(r.failoverChecks(base, now));
  assert.equal(good.ready, true);
  assert.equal(good.score, 100);
  const bad = r.readiness(
    r.failoverChecks(
      {
        ...base,
        lastGoodBackupAgeMinutes: null,
        encryptedLatest: false,
        lastDrillPassedAt: null,
        dependenciesWithoutFallback: ["DNS"],
      },
      now,
    ),
  );
  assert.equal(bad.ready, false);
  assert.deepEqual(bad.failing, ["backup_fresh", "backup_encrypted", "drill_recent", "fallbacks"]);
  assert.equal(
    r.readiness(r.failoverChecks({ ...base, lastDrillPassedAt: d("2026-01-01T00:00:00Z") }, now))
      .failing[0],
    "drill_recent",
  );
});

test("BKP019 reconcile counts", () => {
  const out = r.reconcileCounts({ users: 100, media: 10, empty: 0 }, { users: 99, media: 10 }, 0);
  assert.deepEqual(
    out.map((x) => [x.table, x.lost, x.ok]),
    [
      ["empty", 0, true],
      ["media", 0, true],
      ["users", 1, false],
    ],
  );
  assert.equal(r.reconcileCounts({ users: 100 }, { users: 99 }, 2)[0].ok, true);
});

test("BKP020 continuity versions", () => {
  assert.equal(r.nextVersion([]), 1);
  assert.equal(r.nextVersion([1, 3, 2]), 4);
  assert.match(r.continuityProblem({ title: "BCP", body: "x".repeat(200) })!, /title/);
  assert.match(
    r.continuityProblem({ title: "Business continuity", body: "short" })!,
    /100 characters/,
  );
  assert.equal(r.continuityProblem({ title: "Business continuity", body: "x".repeat(200) }), null);
  assert.deepEqual(r.lineDiff("a\nb\nc", "a\nc\nd"), { added: 1, removed: 1 });
  assert.equal(r.reviewDue(null, now), true);
  assert.equal(r.reviewDue(d("2026-12-01T00:00:00Z"), now), false);
  assert.equal(r.reviewDue(d("2025-01-01T00:00:00Z"), now), true);
});
