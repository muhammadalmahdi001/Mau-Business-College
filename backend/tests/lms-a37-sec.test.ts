import test from "node:test";
import assert from "node:assert/strict";
import * as S from "../src/lib/a37-sec-rules.ts";
const now = new Date("2027-01-20T09:00:00Z");
const DAY = 86_400_000;
test("SEC001: HTTPS decision and HSTS", () => {
  const b = {
    enabled: true,
    proto: "http",
    host: "lms.example.org",
    method: "GET",
    path: "/api/x",
  };
  assert.deepEqual(S.httpsDecision({ ...b, enabled: false }), { action: "pass" });
  assert.deepEqual(S.httpsDecision({ ...b, proto: "https" }), { action: "pass" });
  assert.deepEqual(S.httpsDecision({ ...b, proto: "https,http" }), { action: "pass" });
  assert.deepEqual(S.httpsDecision(b), {
    action: "redirect",
    status: 308,
    location: "https://lms.example.org/api/x",
  });
  assert.equal((S.httpsDecision({ ...b, method: "POST" }) as { status: number }).status, 426);
  assert.deepEqual(S.httpsDecision({ ...b, host: "evil.com/\\x" }), { action: "refuse" });
  assert.deepEqual(S.httpsDecision({ ...b, path: "/api/health" }), { action: "pass" });
  assert.equal(S.hstsHeader(365, true, false), "max-age=31536000; includeSubDomains");
  assert.match(S.hstsProblem(0, true, false)!, /1 to 730/);
  assert.match(S.hstsProblem(100, true, true)!, /365/);
  assert.equal(S.hstsProblem(365, true, true), null);
});
test("SEC006: CSRF decision", () => {
  const b = {
    method: "POST",
    hasBearer: true,
    hasCookie: false,
    allowedOrigins: ["https://lms.example.org"],
    host: "api.example.org",
  };
  assert.equal(S.csrfDecision({ ...b, method: "GET", origin: "https://evil.com" }).allow, true);
  assert.equal(S.csrfDecision({ ...b, origin: "https://lms.example.org" }).allow, true);
  assert.equal(S.csrfDecision({ ...b }).allow, true);
  assert.equal(
    S.csrfDecision({ ...b, hasBearer: false, hasCookie: true, origin: "https://evil.com" }).allow,
    false,
  );
  assert.equal(S.csrfDecision({ ...b, hasBearer: false, hasCookie: true }).allow, false);
  assert.equal(S.csrfDecision({ ...b, hasBearer: false, secFetchSite: "cross-site" }).allow, false);
  assert.equal(S.csrfDecision({ ...b, origin: "null" }).allow, false);
  assert.equal(
    S.csrfDecision({
      ...b,
      hasBearer: false,
      hasCookie: true,
      referer: "https://lms.example.org/page",
    }).allow,
    true,
  );
  assert.equal(
    S.csrfDecision({ ...b, hasBearer: true, hasCookie: true, origin: "https://evil.com" }).allow,
    false,
  );
});
test("SEC008: cookies", () => {
  assert.deepEqual(S.secureCookieOpts("sid", {}, true), {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
  });
  assert.equal(S.secureCookieOpts("sid", { secure: false }, true).secure, true); // production never allows an insecure cookie
  assert.equal(S.secureCookieOpts("__Host-sid", { path: "/x", secure: false }, false).secure, true);
  assert.equal(S.secureCookieOpts("__Host-sid", { path: "/x" }, false).path, "/");
  assert.equal(S.secureCookieOpts("sid", { sameSite: "none" }, false).sameSite, "lax");
  assert.equal(S.secureCookieOpts("sid", { maxAge: 99 * 365 * DAY }, true).maxAge, 30 * DAY);
  assert.deepEqual(S.cookieProblems("sid=1; Path=/; HttpOnly; Secure; SameSite=Strict", true), []);
  assert.deepEqual(S.cookieProblems("sid=1; Path=/", true), [
    "missing HttpOnly",
    "missing Secure",
    "missing SameSite",
  ]);
  assert.match(
    S.cookieProblems(
      "__Host-a=1; Path=/; Domain=x.org; HttpOnly; Secure; SameSite=Lax",
      true,
    ).join(),
    /__Host-/,
  );
});
test("SEC009: CSP", () => {
  const c = {
    reportOnly: false,
    reportUri: "/r",
    extraConnect: ["https://api.x.org"],
    extraImg: ["https:"],
  };
  const p = S.buildCsp(c);
  assert.match(p, /script-src 'self'(;|$)/);
  assert.match(p, /connect-src 'self' https:\/\/api\.x\.org/);
  assert.match(p, /report-uri \/r$/);
  assert.equal(S.cspProblem(p), null);
  assert.match(
    S.cspProblem(
      "default-src 'self'; script-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'self'",
    )!,
    /unsafe/,
  );
  assert.match(
    S.cspProblem("default-src *; object-src 'none'; frame-ancestors 'self'")!,
    /wildcard/,
  );
  assert.deepEqual(
    S.parseCspReport({
      "csp-report": {
        "effective-directive": "script-src-elem",
        "blocked-uri": "https://evil/x.js?a=1",
        "document-uri": "https://lms/x",
      },
    }),
    { directive: "script-src-elem", blocked: "https://evil/x.js?a=1", document: "https://lms/x" },
  );
  assert.equal(S.parseCspReport({}), null);
  assert.equal(S.parseCspReport({ "csp-report": {} }), null);
  assert.deepEqual(
    S.topViolations([
      { directive: "a", blocked: "x?1", document: "" },
      { directive: "a", blocked: "x?2", document: "" },
      { directive: "b", blocked: "y", document: "" },
    ])[0],
    { directive: "a", blocked: "x", count: 2 },
  );
});
test("SEC015/SEC017: rate limiting and abuse", () => {
  assert.equal(S.rateClass("POST", "/api/auth/login"), "auth");
  assert.equal(S.rateClass("GET", "/api/finance/export"), "export");
  assert.equal(S.rateClass("GET", "/api/courses"), "read");
  assert.equal(S.rateClass("PATCH", "/api/courses/1"), "write");
  let h: number[] = [];
  for (let i = 0; i < 3; i++) {
    const r = S.slide(h, 1000 + i, 3, 10_000);
    assert.equal(r.allowed, true);
    h = r.hits;
  }
  const x = S.slide(h, 5000, 3, 10_000);
  assert.equal(x.allowed, false);
  assert.equal(x.retryAfterSec, 6);
  assert.equal(S.slide(x.hits, 12_000, 3, 10_000).allowed, true);
  assert.match(S.limitsProblem({ read: { limit: 0, windowMs: 1000 } })!, /limit/);
  assert.match(S.limitsProblem({ read: { limit: 5, windowMs: 10 } })!, /window/);
  assert.equal(S.limitsProblem({ read: { limit: 5, windowMs: 1000 } }), null);
  assert.equal(S.rateKey("u1", "1.1.1.1", "read"), "read|u:u1");
  assert.equal(S.rateKey(undefined, "1.1.1.1", "read"), "read|ip:1.1.1.1");
  assert.equal(S.shouldBlock([1, 2, 3, 4], 100), false);
  assert.equal(S.shouldBlock([1, 2, 3, 4, 5], 100), true);
  assert.equal(S.shouldBlock([1, 2, 3, 4, 5], 10 * 60_000), false);
  assert.equal(
    S.abusePattern({ distinctIds: 1000, requests: 1200, errors4xx: 0, minutes: 5 }),
    "enumeration",
  );
  assert.equal(
    S.abusePattern({ distinctIds: 1, requests: 100, errors4xx: 90, minutes: 5 }),
    "probing",
  );
  assert.equal(
    S.abusePattern({ distinctIds: 1, requests: 2500, errors4xx: 0, minutes: 5 }),
    "flooding",
  );
  assert.equal(S.abusePattern({ distinctIds: 3, requests: 50, errors4xx: 2, minutes: 5 }), null);
});
test("SEC055: session timeouts", () => {
  assert.equal(S.timeoutProblem(S.DEFAULT_TIMEOUT), null);
  assert.match(S.timeoutProblem({ ...S.DEFAULT_TIMEOUT, absoluteMinutes: 5 })!, /15 minutes/);
  assert.match(S.timeoutProblem({ ...S.DEFAULT_TIMEOUT, idleMinutes: 3 })!, /Idle/);
  assert.match(
    S.timeoutProblem({ ...S.DEFAULT_TIMEOUT, privilegedAbsoluteMinutes: 900 })!,
    /Privileged/,
  );
  assert.equal(S.ttlMinutesFor(S.DEFAULT_TIMEOUT, true), 480);
  assert.equal(S.ttlMinutesFor(S.DEFAULT_TIMEOUT, false), 720);
  assert.equal(S.idleExpired(new Date(now.getTime() - 31 * 60_000), now, 30), true);
  assert.equal(S.idleExpired(new Date(now.getTime() - 31 * 60_000), now, 0), false);
});
test("SEC057: monitoring alerts", () => {
  const quiet: S.SecSignals = {
    failedByIp: {},
    failedByEmail: {},
    lockouts: 0,
    mfaFailures: 0,
    privilegedLoginsOffHours: [],
    newDevicePrivileged: [],
    abuseBlocks: 0,
    cspViolations: 0,
    auditChainBroken: false,
  };
  assert.deepEqual(S.alertsFrom(quiet, "w"), []);
  const a = S.alertsFrom(
    {
      ...quiet,
      failedByIp: { "1.1.1.1": 120 },
      failedByEmail: { "a@x.org": 11 },
      lockouts: 12,
      mfaFailures: 20,
      privilegedLoginsOffHours: ["r@x.org"],
      auditChainBroken: true,
    },
    "w",
  );
  assert.deepEqual(
    a.map((x) => x.kind),
    [
      "credential_stuffing",
      "account_attack",
      "mass_lockout",
      "mfa_guessing",
      "off_hours_privileged",
      "audit_chain_broken",
    ],
  );
  assert.equal(a[0].severity, "high");
  assert.equal(a.at(-1)!.severity, "critical");
  assert.equal(S.isOffHours(new Date("2027-01-20T22:00:00Z")), true);
  assert.equal(S.isOffHours(new Date("2027-01-20T09:00:00Z")), false);
  assert.equal(S.isOffHours(new Date("2027-01-23T09:00:00Z")), true);
  assert.equal(S.windowKey(new Date(0)), "0");
  assert.equal(S.windowKey(new Date(15 * 60_000)), "1");
});
test("SEC058: DoS limits", () => {
  assert.equal(S.dosProblem(S.DEFAULT_DOS), null);
  assert.match(S.dosProblem({ ...S.DEFAULT_DOS, maxInFlight: 2 })!, /10 to 5000/);
  assert.match(S.dosProblem({ ...S.DEFAULT_DOS, keepAliveTimeoutMs: 30_000 })!, /Keep-alive/);
  assert.equal(S.shedLoad(200, S.DEFAULT_DOS, "/api/courses"), true);
  assert.equal(S.shedLoad(200, S.DEFAULT_DOS, "/api/health"), false);
  assert.equal(S.shedLoad(199, S.DEFAULT_DOS, "/x"), false);
  assert.equal(S.bodyLimitBytes("/api/auth/login", S.DEFAULT_DOS), 16 * 1024);
  assert.equal(S.bodyLimitBytes("/api/courses", S.DEFAULT_DOS), 2 * 1024 * 1024);
});
test("SEC019/SEC020: field encryption and key versions", () => {
  const k1 = "k".repeat(40),
    k2 = "j".repeat(40);
  const s = S.sealField("12345678", k1, 1, "StaffProfile");
  assert.match(s, /^v1\./);
  assert.equal(S.sealedVersion(s), 1);
  assert.equal(S.openField(s, k1, "StaffProfile"), "12345678");
  assert.equal(S.openField(s, k2, "StaffProfile"), null);
  assert.equal(S.openField(s, k1, "Other"), null);
  assert.notEqual(S.sealField("12345678", k1, 1, "StaffProfile"), s);
  assert.equal(S.openField(s.slice(0, -2) + "xx", k1, "StaffProfile"), null);
  assert.equal(
    S.blindIndex(" 1234 5678 ", k1, "nationalId"),
    S.blindIndex("12345678", k1, "nationalId"),
  );
  assert.notEqual(
    S.blindIndex("12345678", k1, "nationalId"),
    S.blindIndex("12345678", k2, "nationalId"),
  );
  assert.equal(S.maskId("12345678"), "****5678");
  assert.equal(S.maskId("123"), "***");
  assert.match(S.fieldProblem("shoeSize", "12345")!, /Unknown/);
  assert.match(S.fieldProblem("nationalId", "12")!, /4 to 40/);
  assert.equal(S.fieldProblem("nationalId", "12345678"), null);
  const vs = [
    { version: 1, envName: "KEY_V1", status: "retired" },
    { version: 2, envName: "KEY_V2", status: "active" },
  ];
  assert.equal(S.activeKey(vs)!.version, 2);
  assert.equal(S.keyVersionProblem({ envName: "KEY_V2" }, vs)!.length > 0, true);
  assert.match(S.keyVersionProblem({ envName: "my secret" }, vs)!, /environment variable/);
  assert.equal(S.keyVersionProblem({ envName: "KEY_V3" }, vs), null);
  assert.equal(S.reencryptNeeded(s, 2), true);
  assert.equal(S.reencryptNeeded(s, 1), false);
});
test("SEC022: service accounts", () => {
  const ok = {
    name: "svc-moodle-sync",
    scopes: ["sync:moodle", "read:courses"],
    expiresAt: new Date(now.getTime() + 90 * DAY),
    ownerId: "u1",
  };
  assert.equal(S.serviceAccountProblem(ok, now), null);
  assert.match(S.serviceAccountProblem({ ...ok, name: "Moodle" }, now)!, /svc-/);
  assert.match(S.serviceAccountProblem({ ...ok, scopes: [] }, now)!, /at least one/);
  assert.match(S.serviceAccountProblem({ ...ok, scopes: ["root"] }, now)!, /Unknown scope/);
  assert.match(
    S.serviceAccountProblem(
      {
        ...ok,
        scopes: [
          "read:students",
          "read:grades",
          "read:courses",
          "read:library",
          "read:attendance",
          "sync:vbl",
        ],
      },
      now,
    )!,
    /least privilege/,
  );
  assert.match(
    S.serviceAccountProblem({ ...ok, expiresAt: new Date(now.getTime() + 400 * DAY) }, now)!,
    /365/,
  );
  assert.match(S.serviceAccountProblem({ ...ok, ownerId: "" }, now)!, /owner/);
  assert.equal(
    S.scopeAllowed(
      { scopes: ["sync:moodle"], status: "active", expiresAt: new Date(now.getTime() + 1) },
      "sync:moodle",
      now,
    ),
    true,
  );
  assert.equal(
    S.scopeAllowed(
      { scopes: ["sync:moodle"], status: "disabled", expiresAt: new Date(now.getTime() + 1) },
      "sync:moodle",
      now,
    ),
    false,
  );
  assert.equal(
    S.scopeAllowed(
      { scopes: ["sync:moodle"], status: "active", expiresAt: new Date(now.getTime() + 1) },
      "write:grades",
      now,
    ),
    false,
  );
  const t = S.newServiceToken();
  assert.match(t, /^svc_/);
  assert.notEqual(S.tokenHash(t), t);
  assert.equal(S.saStale(null, new Date(now.getTime() - 100 * DAY), now), true);
  assert.equal(S.saStale(new Date(now.getTime() - 5 * DAY), new Date(0), now), false);
});
test("SEC027/SEC038/SEC044: retention, minimisation, deletion", () => {
  assert.match(S.auditRetentionProblem(365)!, /7 years/);
  assert.equal(S.auditRetentionProblem(2555), null);
  assert.match(S.auditRetentionProblem(365 * 25)!, /20 years/);
  const old = new Date(now.getTime() - 3000 * DAY);
  assert.equal(S.auditPurgeEligible({ createdAt: old, sealed: true }, now, 2555, false), true);
  assert.equal(S.auditPurgeEligible({ createdAt: old, sealed: false }, now, 2555, false), false);
  assert.equal(S.auditPurgeEligible({ createdAt: old, sealed: true }, now, 2555, true), false);
  assert.equal(S.auditPurgeEligible({ createdAt: now, sealed: true }, now, 2555, false), false);
  const st: S.FieldStat[] = [
    { model: "Student", field: "religion", populated: 0, total: 100, optional: true },
    { model: "Student", field: "nationalIdNo", populated: 1, total: 100, optional: true },
    { model: "Student", field: "phone", populated: 90, total: 100, optional: true },
    { model: "Student", field: "x", populated: 0, total: 5, optional: true },
  ];
  assert.deepEqual(S.unusedFields(st), ["Student.religion"]);
  assert.deepEqual(S.rarelyUsed(st), [{ field: "Student.nationalIdNo", populated: 1, total: 100 }]);
  assert.deepEqual(
    S.minimisationFlags(
      [
        { model: "Student", field: "nationalIdNo", purpose: "identification", required: false },
        { model: "Student", field: "phone", purpose: "contact", required: false },
      ],
      st,
    ),
    ["Student.nationalIdNo"],
  );
  assert.match(
    S.inventoryProblem({
      model: "Student",
      field: "phone",
      purpose: "fun",
      legalBasis: "consent",
    })!,
    /Purpose/,
  );
  assert.match(
    S.inventoryProblem({ model: "Student", field: "phone", purpose: "contact", legalBasis: "x" })!,
    /legal basis/,
  );
  assert.equal(
    S.inventoryProblem({
      model: "Student",
      field: "phone",
      purpose: "contact",
      legalBasis: "contract",
    }),
    null,
  );
  assert.equal(
    S.retentionRuleProblem({
      recordClass: "failed_logins",
      retainDays: 90,
      action: "delete",
      enabled: true,
    }),
    null,
  );
  assert.match(
    S.retentionRuleProblem({
      recordClass: "student_records",
      retainDays: 90,
      action: "delete",
      enabled: true,
    })!,
    /not safe/,
  );
  assert.equal(
    S.retentionRuleProblem({
      recordClass: "student_records",
      retainDays: 3650,
      action: "review",
      enabled: true,
    }),
    null,
  );
  assert.match(
    S.retentionRuleProblem({
      recordClass: "failed_logins",
      retainDays: 5,
      action: "delete",
      enabled: true,
    })!,
    /30 days/,
  );
  assert.match(
    S.retentionRuleProblem({
      recordClass: "csp_reports",
      retainDays: 5,
      action: "shred",
      enabled: true,
    })!,
    /Action/,
  );
  const held = S.heldClasses([
    { recordClass: "csp_reports", reference: "C1", releasedAt: null },
    { recordClass: "sso_states", reference: "C2", releasedAt: now },
  ]);
  assert.deepEqual([...held], ["csp_reports"]);
  const r = { recordClass: "csp_reports", retainDays: 30, action: "delete", enabled: true };
  assert.equal(S.dueForAction(r, held), false);
  assert.equal(S.dueForAction({ ...r, recordClass: "sso_states" }, held), true);
  assert.equal(S.dueForAction({ ...r, enabled: false, recordClass: "x" }, held), false);
  assert.equal(S.cutoff(r, now).getTime(), now.getTime() - 30 * DAY);
  assert.match(
    S.holdProblem({ recordClass: "audit_logs", reason: "short", reference: "CASE-1" })!,
    /why/,
  );
  assert.equal(
    S.holdProblem({
      recordClass: "audit_logs",
      reason: "Fraud investigation 2027",
      reference: "CASE-1",
    }),
    null,
  );
});
test("SEC049/SEC053: access-review campaigns", () => {
  assert.deepEqual(S.areasFor("FINANCE_OFFICER").sort(), ["finance", "student_records"]);
  assert.deepEqual(S.areasFor("STUDENT"), []);
  assert.ok(S.areasFor("SUPER_ADMIN").length >= 4);
  assert.match(
    S.campaignOpenProblem(
      { kind: "x", title: "Review", dueAt: new Date(now.getTime() + DAY), openCampaigns: 0 },
      now,
    )!,
    /Kind/,
  );
  assert.match(
    S.campaignOpenProblem(
      {
        kind: "privileged",
        title: "Q1 review",
        dueAt: new Date(now.getTime() + DAY),
        openCampaigns: 1,
      },
      now,
    )!,
    /already open/,
  );
  assert.equal(
    S.campaignOpenProblem(
      {
        kind: "privileged",
        title: "Q1 review",
        dueAt: new Date(now.getTime() + DAY),
        openCampaigns: 0,
      },
      now,
    ),
    null,
  );
  const d = {
    reviewerId: "r",
    subjectId: "s",
    decision: "remove",
    note: "Left the finance team",
    subjectRole: "ACCOUNTANT",
    reviewerRole: "ICT_ADMIN",
  };
  assert.equal(S.itemDecisionProblem(d), null);
  assert.match(S.itemDecisionProblem({ ...d, subjectId: "r" })!, /own access/);
  assert.match(S.itemDecisionProblem({ ...d, note: "" })!, /what should change/);
  assert.equal(S.itemDecisionProblem({ ...d, decision: "keep", note: "" }), null);
  assert.match(S.itemDecisionProblem({ ...d, reviewerRole: "TRAINER" })!, /Only/);
  assert.match(S.itemDecisionProblem({ ...d, subjectRole: "SUPER_ADMIN" })!, /super administrator/);
  assert.deepEqual(S.campaignProgress([{ decision: "keep" }, { decision: null }]), {
    total: 2,
    decided: 1,
    pct: 50,
  });
  assert.match(S.signOffProblem({ total: 2, decided: 1 }, "a", "b", "PRINCIPAL")!, /1 account/);
  assert.match(S.signOffProblem({ total: 2, decided: 2 }, "b", "b", "PRINCIPAL")!, /second person/);
  assert.match(S.signOffProblem({ total: 2, decided: 2 }, "a", "b", "TRAINER")!, /Only/);
  assert.equal(S.signOffProblem({ total: 2, decided: 2 }, "a", "b", "AUDITOR"), null);
  assert.match(S.signOffProblem({ total: 0, decided: 0 }, "a", "b", "AUDITOR")!, /nothing/);
  assert.deepEqual(
    S.privilegedFlags({
      role: "REGISTRAR",
      isActive: true,
      mfaEnabled: false,
      daysIdle: 60,
      delegations: 1,
    }),
    ["no_mfa", "idle", "has_delegations"],
  );
});
test("SEC051: test-data protection", () => {
  assert.equal(S.isSafeTestEmail("a@example.org"), true);
  assert.equal(S.isSafeTestEmail("a@mail.test.local"), true);
  assert.equal(S.isSafeTestEmail("a@gmail.com"), false);
  const m = S.maskedRow(
    {
      id: "1",
      email: "jane@gmail.com",
      phone: "+254712345678",
      fullName: "Jane Wanjiku",
      nationalIdNo: "12345678",
      passwordHash: "$2b$x",
      unitCode: "BUS101",
      role: "TRAINER",
    },
    "salt",
  );
  assert.match(m.email, /^user-[0-9a-f]{10}@example\.org$/);
  assert.equal(m.nationalIdNo, "REDACTED");
  assert.equal(m.passwordHash, "REDACTED");
  assert.match(m.fullName, /^Test Person [0-9A-F]{4}$/);
  assert.equal(m.unitCode, "BUS101");
  assert.equal(m.role, "TRAINER");
  assert.notEqual(m.phone, "+254712345678");
  assert.equal(
    S.maskedRow({ email: "jane@gmail.com" }, "salt").email,
    S.maskedRow({ email: "JANE@gmail.com" }, "salt").email,
  );
  assert.match(S.realDataProblem("staging", 5, 10)!, /5 of 10/);
  assert.equal(S.realDataProblem("production", 5, 10), null);
  assert.equal(S.realDataProblem("test", 0, 10), null);
  assert.equal(S.isProdLike(undefined), true);
  assert.equal(S.isProdLike("test"), false);
});
test("SEC060: acceptance checks", () => {
  const good: S.AcceptanceInput = {
    httpsEnforced: true,
    hstsDays: 365,
    csrfOn: true,
    cspPolicyProblem: null,
    rateLimitOn: true,
    sessionTimeoutProblem: null,
    adminMfaEnforced: true,
    backupFreshDays: 1,
    openCriticalVulns: 0,
    keysOverdue: 0,
    auditChainOk: true,
    defaultSecretsInUse: false,
    jwtSecretLength: 64,
    passwordMinLength: 12,
    piaOutstanding: 0,
  };
  const cs = S.acceptanceChecks(good);
  assert.equal(cs.length, 13);
  assert.ok(cs.every((c) => c.ok));
  assert.equal(S.acceptanceVerdict(cs, true), "accepted");
  assert.equal(S.acceptanceVerdict(cs, false), "awaiting_manual_signoff");
  const bad = S.acceptanceChecks({
    ...good,
    httpsEnforced: false,
    backupFreshDays: null,
    auditChainOk: null,
    jwtSecretLength: 10,
  });
  assert.deepEqual(
    bad.filter((c) => !c.ok).map((c) => c.code),
    ["SA-01", "SA-07", "SA-10", "SA-11"],
  );
  assert.equal(S.acceptanceVerdict(bad, true), "failed");
  assert.equal(S.MANUAL_CHECKS.length, 4);
});
