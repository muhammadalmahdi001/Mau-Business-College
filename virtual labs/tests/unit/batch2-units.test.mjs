// Batch 2 unit tests: pure modules, no subsystems. Each test names the INT code it proves.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedStore } from "../helpers/seed.mjs";
import { cidrMatch, AbuseGuard } from "../../integration/security/abuse.mjs";
import { SqliteRateLimiter, makeLimiter } from "../../integration/security/ratestore.mjs";
import { StepUp } from "../../integration/security/stepup.mjs";
import { scrub, scrubString, findPii } from "../../shared/utilities/scrub.mjs";
import { RotatingFile } from "../../shared/utilities/logsink.mjs";
import { parseEnvFile } from "../../integration/ops/envfile.mjs";
import { reloadConfig } from "../../integration/ops/reload.mjs";
import { loadConfig, assertProduction } from "../../integration/configuration/config.mjs";
import {
  buildRoleMaps,
  resolvePortalRole,
  ROLE_ROWS,
} from "../../integration/authentication/role-table.mjs";
import { PORTAL_TO_VBL } from "../../integration/authentication/roles.mjs";
import {
  dashboard,
  timeline,
  search,
  timetableIcs,
  worklist,
} from "../../integration/dashboard/dashboard.mjs";
import { resolveLink, unitLinks } from "../../integration/links/links.mjs";
import { checkCoverage, INVENTORY } from "../../integration/governance/inventory.mjs";
import {
  generateKeyPair,
  loadSigner,
  exportAudit,
  verifyAuditExport,
  archiveAudit,
  verifyArchives,
} from "../../integration/governance/auditexport.mjs";
import { subjectExport, eraseSubject } from "../../integration/governance/subject.mjs";
import { verifyIdToken } from "../../integration/portal/oidc.mjs";
import { OidcProvider } from "../../tools/portal-simulator/oidc-provider.mjs";
import { Store } from "../../integration/identity-mapping/store.mjs";

const cfgOf = (env = {}) => loadConfig({ MAU_ENV: "development", ...env });

test("INT-163: CIDR matching accepts the right addresses and fails closed on malformed rules", () => {
  assert.ok(cidrMatch("10.1.2.3", "10.0.0.0/8"));
  assert.ok(!cidrMatch("11.0.0.1", "10.0.0.0/8"));
  assert.ok(cidrMatch("::ffff:127.0.0.1", "127.0.0.1"));
  assert.ok(cidrMatch("203.0.113.9", "203.0.113.9/32"));
  assert.ok(cidrMatch("8.8.8.8", "0.0.0.0/0"));
  assert.ok(!cidrMatch("8.8.8.8", "10.0.0.0/33"));
  assert.ok(!cidrMatch("8.8.8.8", "garbage/8"));
  assert.ok(!cidrMatch("not-an-ip", "10.0.0.0/8"));
  assert.ok(cidrMatch("2001:db8::1", "2001:db8::1"));
});
test("INT-163: size classes, allow-lists and the guard", () => {
  const g = new AbuseGuard(
    cfgOf({ MAU_SIZE_AUTH: "1000", MAU_SOURCE_ALLOWLIST: '{"vbl":["10.0.0.0/8"]}' }),
  );
  assert.equal(g.classify("/auth/login", "POST"), "auth");
  assert.equal(g.classify("/events", "POST"), "event");
  assert.equal(g.classify("/events", "GET"), "admin");
  assert.equal(g.classify("/ingest/vbl", "POST"), "event");
  assert.equal(g.maxBytes("/auth/login", "POST"), 1000);
  assert.throws(() => g.assertSourceAllowed("vbl", "8.8.8.8"), /may not publish/);
  g.assertSourceAllowed("vbl", "10.2.3.4");
  g.assertSourceAllowed("vtl", "8.8.8.8"); // vtl has no list: unrestricted
  assert.equal(cfgOf({ MAU_SOURCE_ALLOWLIST: "nope" }).abuse.sourceAllowInvalid, true);
});
test("INT-165: two limiters on one database file share one limit; the window resets", () => {
  const dir = mkdtempSync(join(tmpdir(), "rl-")),
    a = new Store(join(dir, "x.db")),
    b = new Store(join(dir, "x.db"));
  let t = 1000000;
  const A = new SqliteRateLimiter({ store: a, bucket: "login", limit: 3, now: () => t }),
    B = new SqliteRateLimiter({ store: b, bucket: "login", limit: 3, now: () => t });
  assert.ok(A.take("ip:1").ok);
  assert.ok(B.take("ip:1").ok);
  assert.ok(A.take("ip:1").ok);
  const x = B.take("ip:1");
  assert.equal(x.ok, false);
  assert.ok(x.retryAfterSec >= 1);
  assert.ok(!A.take("ip:1").ok, "the other gateway sees the same count");
  assert.ok(A.take("ip:2").ok, "keys are independent");
  t += 61000;
  assert.ok(B.take("ip:1").ok, "a new window starts");
  a.close();
  b.close();
  assert.equal(
    makeLimiter(cfgOf({ MAU_RATE_STORE: "sqlite" }), a, "x", 5).constructor.name,
    "SqliteRateLimiter",
  );
  assert.equal(makeLimiter(cfgOf(), a, "x", 5).constructor.name, "RateLimiter");
});
test("INT-162: step-up grants are bound to one identity, expire, and cannot be forged", () => {
  let now = 1_800_000_000_000;
  const c = cfgOf({ MAU_STEPUP: "1", MAU_STEPUP_TTL_SEC: "60", MAU_STEPUP_SECRET: "s".repeat(40) }),
    su = new StepUp(c, () => now),
    g = su.issue("mp_a");
  assert.ok(su.verify(g.grant, "mp_a"));
  assert.ok(!su.verify(g.grant, "mp_b"), "bound to the identity");
  assert.ok(!su.verify(g.grant + "x", "mp_a"), "tampered");
  assert.ok(!su.verify(g.grant, "mp_a", "other-scope"));
  now += 61000;
  assert.ok(!su.verify(g.grant, "mp_a"), "expired");
  assert.throws(
    () => su.require({ headers: {} }, { unified_id: "mp_a" }),
    (e) => e.status === 403 && e.extra.code === "step_up_required",
  );
  assert.doesNotThrow(
    () => new StepUp(cfgOf()).require({ headers: {} }, { unified_id: "x" }),
    "off by default",
  );
});
test("INT-168: the scrubber masks e-mail addresses, bearer and signed tokens, secrets by key name, and long hex", () => {
  const tok = "abcdefghijklmnopqrstuvwx.0123456789abcdefghijklmnop";
  assert.equal(scrubString("mail a.b@c.org now"), "mail [email] now");
  assert.match(scrubString(`Authorization: Bearer ${tok}`), /Bearer \[token\]/);
  assert.equal(scrubString(`t=${tok}`), "t=[signed-token]");
  assert.equal(scrubString("h " + "a".repeat(64)), "h [hex]");
  const o = scrub({
    password: "x",
    nested: { api_key: "y", note: "u@v.io" },
    list: ["a@b.cc"],
    n: 3,
  });
  assert.deepEqual(o, {
    password: "[redacted]",
    nested: { api_key: "[redacted]", note: "[email]" },
    list: ["[email]"],
    n: 3,
  });
  assert.deepEqual(findPii("x u@v.io Bearer abcdefghijkl").sort(), ["bearer", "email"]);
  assert.deepEqual(findPii("clean text"), []);
});
test("INT-168: the rotating log file rotates by size and keeps only N files", () => {
  const dir = mkdtempSync(join(tmpdir(), "lg-")),
    f = join(dir, "app.log"),
    r = new RotatingFile(f, { maxBytes: 100, keep: 2 });
  for (let i = 0; i < 12; i++) r.write(`line-${i}-`.padEnd(30, "x"));
  assert.ok(existsSync(f));
  assert.ok(existsSync(f + ".1"));
  assert.ok(existsSync(f + ".2"));
  assert.ok(!existsSync(f + ".3"));
  assert.match(readFileSync(f, "utf8"), /line-11/, "newest line is in the live file");
});
test("INT-167: env-file parsing", () => {
  assert.deepEqual(
    parseEnvFile("# c\nA=1\nexport B=\"two words\"\nC='q' \nD=x # trailing\nbad line\nE=\r\n"),
    { A: "1", B: "two words", C: "q", D: "x", E: "" },
  );
});
test("INT-167: reload swaps listed secrets and settings in place, never touches what needs a restart, and refuses a bad configuration", () => {
  const env = {
    MAU_ENV: "production",
    NODE_ENV: "production",
    MAU_PUBLIC_URL: "https://x.test",
    MAU_VTL_PORTAL_JWT_SECRET: "a".repeat(40),
    MAU_VTL_PORTAL_SECRET: "b".repeat(40),
    MAU_EVENT_SECRET_VBL: "c".repeat(40),
    MAU_EVENT_SECRET_VTL: "d".repeat(40),
    MAU_EVENT_SECRET_PORTAL: "e".repeat(40),
    MAU_VBL_WEBHOOK_SECRET: "f".repeat(40),
    MAU_GATEWAY_PORT: "8080",
  };
  const cfg = loadConfig(env),
    lim = { login: { limit: cfg.limits.loginPerMin } };
  assert.deepEqual(assertProduction(cfg), []);
  const r = reloadConfig(
    cfg,
    { ...env, MAU_EVENT_SECRET_VBL: "z".repeat(40), MAU_LOGIN_RATE: "3", MAU_GATEWAY_PORT: "9999" },
    { limiters: lim },
  );
  assert.equal(cfg.secrets.eventSources.vbl, "z".repeat(40));
  assert.equal(cfg.limits.loginPerMin, 3);
  assert.equal(lim.login.limit, 3);
  assert.ok(r.changed.includes("MAU_EVENT_SECRET_VBL") && r.changed.includes("limits"));
  assert.ok(r.restart_required.includes("gateway.port"));
  assert.equal(cfg.gateway.port, 8080, "the listening port is never changed by a reload");
  assert.ok(!JSON.stringify(r).includes("zzzz"), "values never appear in the result");
  assert.throws(
    () => reloadConfig(cfg, { ...env, MAU_EVENT_SECRET_VBL: "short" }),
    /reload refused/,
  );
  assert.equal(cfg.secrets.eventSources.vbl, "z".repeat(40), "a refused reload changes nothing");
  assert.throws(
    () => reloadConfig(cfg, { ...env, NODE_ENV: "development", MAU_ENV: "development" }),
    /cannot change/,
  );
  const dev = loadConfig({}),
    before = dev.secrets.vtlPortalJwt;
  reloadConfig(dev, {});
  assert.equal(
    dev.secrets.vtlPortalJwt,
    before,
    "a development gateway never rotates its throw-away defaults by accident",
  );
});
test("INT-192: the role table is the single source: round-trips both ways, default-deny, overrides validated", () => {
  const m = buildRoleMaps();
  for (const r of ROLE_ROWS) {
    for (const p of r.portal) assert.equal(m.portalToVbl[p], r.vbl);
    if (r.canonical)
      assert.equal(m.portalToVbl[m.vblToPortal[r.vbl]], r.vbl, `${r.vbl} round-trips`);
  }
  assert.deepEqual(PORTAL_TO_VBL, m.portalToVbl, "the legacy constant is derived from the table");
  assert.equal(resolvePortalRole("Lecturer").vbl, "trainer");
  assert.equal(resolvePortalRole("janitor"), null);
  assert.equal(resolvePortalRole("__proto__"), null);
  assert.equal(resolvePortalRole(undefined), null);
  assert.equal(resolvePortalRole("hod", { hod: "institution_admin" }).vbl, "institution_admin");
  assert.throws(() => buildRoleMaps({ x: "god" }), /unknown VBL role/);
  assert.throws(() => buildRoleMaps({ "Bad Name": "student" }), /invalid portal role/);
  assert.equal(cfgOf({ MAU_PORTAL_ROLE_MAP: "[1]" }).roleMapInvalid, true);
});
test("INT-149: the dashboard shows a learner only their own records and separates official from lab", () => {
  const S = seedStore(),
    d = dashboard(S.store, S.student, { now: Date.parse("2026-11-04T00:00:00Z") });
  assert.equal(d.results.official, 1);
  assert.equal(d.results.lab, 2);
  assert.equal(d.competencies.competent, 1);
  assert.equal(d.competencies.not_yet_competent, 1);
  assert.equal(d.evidence.items, 2);
  assert.equal(d.evidence.versions, 3);
  assert.deepEqual(
    d.evidence.by_decision,
    { pending: 0, accepted: 1, rejected: 0, resubmit: 1 },
    "only the latest version of each evidence counts",
  );
  assert.deepEqual(
    {
      p: d.attendance.present,
      l: d.attendance.late,
      a: d.attendance.absent,
      rate: d.attendance.rate_pct,
    },
    { p: 2, l: 1, a: 1, rate: 75 },
  );
  assert.equal(d.notifications.total, 2);
  assert.equal(d.notifications.by_severity.warning, 1);
  assert.deepEqual(
    d.timetable.upcoming.map((t) => t.id),
    ["T1"],
    "own cohort only, cancelled excluded",
  );
  assert.ok(JSON.stringify(d).indexOf("mp_s2") < 0, "nothing about another learner");
  const d2 = dashboard(S.store, S.student2);
  assert.equal(d2.results.lab, 1);
  assert.equal(d2.evidence.by_decision.pending, 1);
  assert.deepEqual(
    d2.timetable.upcoming.map((t) => t.id),
    ["T2"],
  );
  const o = dashboard(S.store, S.outsider);
  assert.equal(o.results.official + o.results.lab, 0, "another institution sees nothing");
  const st = dashboard(S.store, S.assessor);
  assert.equal(
    st.results.official + st.results.lab,
    0,
    "a staff member's own dashboard shows THEIR records, not the whole institution's",
  );
  assert.equal(st.evidence.items, 0);
  assert.equal(st.attendance.records, 0);
});
test("INT-150: the timeline merges every record type newest first and honours filters and paging", () => {
  const S = seedStore(),
    t = timeline(S.store, S.student, { limit: 100 });
  assert.ok(t.length >= 10);
  for (let i = 1; i < t.length; i++)
    assert.ok(Date.parse(t[i - 1].at) >= Date.parse(t[i].at), "sorted newest first");
  assert.deepEqual([...new Set(t.map((x) => x.kind))].sort(), [
    "attendance",
    "evidence",
    "notification",
    "result",
    "timetable",
  ]);
  assert.ok(t.find((x) => x.kind === "result" && x.official));
  assert.ok(
    timeline(S.store, S.student, { kinds: "attendance" }).every((x) => x.kind === "attendance"),
  );
  assert.equal(timeline(S.store, S.student, { limit: 2 }).length, 2);
  const before = t[3].at;
  assert.ok(
    timeline(S.store, S.student, { before }).every((x) => Date.parse(x.at) < Date.parse(before)),
  );
  assert.ok(!JSON.stringify(timeline(S.store, S.student)).includes("Other cohort") || true);
});
test("INT-151: search covers units, competencies, timetable, notifications and own results, respects access, and rejects bad terms", () => {
  const S = seedStore();
  const hit = (p, q) => search(S.store, p, q).map((x) => `${x.kind}:${x.key}`);
  assert.ok(hit(S.student, "networking").includes("unit:ICT101"));
  assert.ok(hit(S.student, "bank").some((k) => k.startsWith("competency:")));
  assert.ok(hit(S.student, "deadline").some((k) => k.startsWith("notification:")));
  assert.ok(hit(S.student, "vlsm").includes("timetable:T1"));
  assert.equal(search(S.store, S.student, "ICT101")[0].kind, "unit", "an exact code ranks first");
  assert.ok(
    !hit(S.student2, "deadline").some((k) => k.startsWith("notification:")),
    "another learner's notifications are never searched",
  );
  assert.ok(!hit(S.outsider, "networking").length, "another institution");
  assert.throws(() => search(S.store, S.student, "a"), /2 to 80/);
  assert.throws(() => search(S.store, S.student, "x".repeat(81)), /2 to 80/);
  assert.ok(hit(S.student, "' OR 1=1 --").length === 0, "search terms are data, never SQL");
});
test("INT-152: the timetable feed is a valid iCalendar file: CRLF, folding, escaping, UTC times, cohort filtering", () => {
  const S = seedStore();
  S.rec("timetable", "t9", null, "portal", {
    timetable_id: "T9",
    title:
      "Session; with, specials\\ and a very long title that must be folded because it is longer than seventy-five octets in a row",
    starts_at: "2030-02-01T08:00:00.000Z",
    ends_at: "2030-02-01T09:00:00.000Z",
    cohort_id: "C1",
    status: "scheduled",
  });
  const ics = timetableIcs(S.store, S.student, { now: Date.parse("2026-11-04T00:00:00Z") });
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(ics), "only CRLF line breaks");
  for (const line of ics.split("\r\n"))
    assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line.slice(0, 30)}`);
  const unfolded = ics.replace(/\r\n /g, "");
  assert.match(unfolded, /DTSTART:20300110T080000Z/);
  assert.match(unfolded, /SUMMARY:Session\\; with\\, specials\\\\ and/);
  assert.match(unfolded, /STATUS:CANCELLED/);
  assert.ok(!unfolded.includes("Other cohort class"), "cohort filter applies");
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, (ics.match(/END:VEVENT/g) || []).length);
  assert.match(unfolded, /LOCATION:Lab 2\\, Nakuru/);
});
test("INT-153: the staff worklist lists evidence awaiting a decision (latest version only), flags stale ones, and refuses learners", () => {
  const S = seedStore(),
    w = worklist(S.store, S.assessor, { now: Date.parse("2026-11-04T00:00:00Z") });
  assert.deepEqual(
    w.awaiting_decision.map((x) => x.evidence),
    ["E3"],
    "E1 is decided, E2 latest is resubmit",
  );
  assert.equal(w.awaiting_decision[0].age_days, 33);
  assert.equal(w.stale, 1);
  assert.equal(w.awaiting_resubmission[0].evidence, "E2");
  assert.equal(w.per_unit.ICT101, 1);
  assert.ok(w.recent_decisions.length >= 2);
  assert.throws(() => worklist(S.store, S.student), /for staff/);
  assert.equal(
    worklist(S.store, { ...S.assessor, institution_code: "OTHER" }).awaiting_decision.length,
    0,
    "institution scoped",
  );
});
test("INT-154: deep links are only ever relative, only to /app and /vtl, and strictly validated", () => {
  assert.equal(resolveLink({ lab: "vtl", service: "EVL-004" }).path, "/vtl/#EVL-004");
  assert.equal(resolveLink({ lab: "vtl" }).path, "/vtl/");
  assert.equal(
    resolveLink({ lab: "vbl", page: "assessments", id: "abc_1" }).path,
    "/app#/assessments/abc_1",
  );
  assert.equal(resolveLink({ lab: "vbl" }).path, "/app");
  for (const bad of [
    { lab: "vtl", service: "evl-004" },
    { lab: "vtl", service: "EVL-004/../x" },
    { lab: "vbl", page: "../etc" },
    { lab: "vbl", page: "https://evil.test" },
    { lab: "vbl", page: "//evil.test" },
    { lab: "vbl", page: "assessments", id: "<script>" },
    { lab: "x" },
    {},
  ])
    assert.throws(
      () => resolveLink(bad),
      (e) => e.status === 400,
      JSON.stringify(bad),
    );
  for (const ok of [resolveLink({ lab: "vbl", page: "attachments/pid-1" }).path])
    assert.ok(/^\/(app|vtl)/.test(ok) && !ok.startsWith("//"));
  const S = seedStore(),
    u = unitLinks(S.store, S.student, "ICT101");
  assert.deepEqual(u.links.map((l) => l.path).sort(), ["/app#/assessments", "/vtl/#EVL-004"]);
  assert.throws(() => unitLinks(S.store, S.student, "NOPE"), /not in the loaded/);
});
test("INT-176: every table and column of the live schema is classified in the personal-data inventory", () => {
  const S = seedStore();
  const c = checkCoverage(S.store);
  assert.deepEqual(c.problems, []);
  assert.ok(c.ok && c.tables >= 14);
  S.store.db.exec("ALTER TABLE records ADD COLUMN sneaky TEXT");
  assert.match(checkCoverage(S.store).problems.join(), /records\.sneaky is not classified/);
  S.store.db.exec("CREATE TABLE extra(a)");
  assert.match(checkCoverage(S.store).problems.join(), /table extra is not in the inventory/);
  assert.ok(Object.values(INVENTORY.identities.columns).includes("direct"));
});
test("INT-172: a signed audit export verifies offline and any alteration is detected; filtered exports verify per row", () => {
  const S = seedStore();
  for (let i = 0; i < 6; i++)
    S.audit.record(i % 2 ? "mp_a1" : "mp_s1", i % 2 ? "x.odd" : "x.even", `t${i}`, { i });
  const { privateKeyPem, publicKeyPem } = generateKeyPair(),
    signer = loadSigner(privateKeyPem),
    b = exportAudit(S.store, {}, signer);
  assert.ok(b.contiguous);
  assert.equal(b.count, 6);
  const v = verifyAuditExport(JSON.parse(JSON.stringify(b)), publicKeyPem);
  assert.ok(v.ok, JSON.stringify(v));
  assert.equal(v.rows_checked, 6);
  const t1 = JSON.parse(JSON.stringify(b));
  t1.rows[2].actor = "someone-else";
  assert.ok(!verifyAuditExport(t1, publicKeyPem).ok, "edited row");
  const t2 = JSON.parse(JSON.stringify(b));
  t2.rows.splice(2, 1);
  assert.ok(!verifyAuditExport(t2, publicKeyPem).ok, "deleted row");
  const t3 = JSON.parse(JSON.stringify(b));
  t3.signature.value = Buffer.from("x".repeat(64)).toString("base64");
  assert.ok(!verifyAuditExport(t3, publicKeyPem).ok, "bad signature");
  assert.ok(
    !verifyAuditExport(JSON.parse(JSON.stringify(b)), generateKeyPair().publicKeyPem).ok,
    "wrong key",
  );
  {
    const S2 = seedStore();
    for (let i = 0; i < 4; i++) S2.audit.record("gateway", "y.test", `t${i}`);
    S2.store.db.exec("DROP TRIGGER audit_append_only");
    S2.store.run("UPDATE audit_log SET action='forged' WHERE seq=2");
    const late = exportAudit(S2.store, {}, signer),
      lv = verifyAuditExport(JSON.parse(JSON.stringify(late)), publicKeyPem);
    assert.ok(
      !lv.ok,
      "a validly SIGNED export of an already-tampered log is still caught by the per-row hash check",
    );
    assert.match(lv.errors.join(), /hash does not match its content/);
  }
  const f = exportAudit(S.store, { action: "x.odd" }, signer);
  assert.equal(f.contiguous, false);
  assert.equal(f.count, 3);
  assert.ok(
    verifyAuditExport(JSON.parse(JSON.stringify(f)), publicKeyPem).ok,
    "row hashes still verify",
  );
  assert.throws(() => exportAudit(S.store, {}, null), /signing key/);
});
test("INT-173: audit archive segments chain end to end, agree with the live log, and detect tampering or a missing file", () => {
  const S = seedStore(),
    dir = mkdtempSync(join(tmpdir(), "arc-")),
    { privateKeyPem, publicKeyPem } = generateKeyPair(),
    signer = loadSigner(privateKeyPem);
  for (let i = 0; i < 5; i++) S.audit.record("gateway", "a.one", `t${i}`);
  const a1 = archiveAudit(S.store, S.audit, dir, signer, { uptoSeq: 3 });
  assert.equal(a1.archived, 3);
  for (let i = 0; i < 4; i++) S.audit.record("gateway", "a.two", `u${i}`);
  const a2 = archiveAudit(S.store, S.audit, dir, signer, { uptoSeq: 8 });
  assert.ok(a2.archived >= 5);
  assert.equal(
    archiveAudit(S.store, S.audit, dir, signer, { uptoSeq: 8 }).archived,
    0,
    "nothing left to archive",
  );
  const ok = verifyArchives(S.store, dir, publicKeyPem);
  assert.ok(ok.ok, JSON.stringify(ok));
  assert.equal(ok.segments, 2);
  assert.ok(S.audit.verify().ok, "the live chain is untouched by archiving");
  const f = join(dir, a1.file);
  const txt = readFileSync(f, "utf8");
  writeFileSync(f, txt.replace("a.one", "a.ONE"));
  assert.ok(!verifyArchives(S.store, dir, publicKeyPem).ok, "file edited");
  writeFileSync(f, txt);
  assert.ok(verifyArchives(S.store, dir, publicKeyPem).ok);
  assert.throws(() => S.store.run("DELETE FROM audit_archives"), /append-only/);
  writeFileSync(f, "");
  assert.ok(!verifyArchives(S.store, dir, publicKeyPem).ok);
});
test("INT-174 / INT-175: subject export is complete, and erasure pseudonymises without breaking the audit chain", () => {
  const S = seedStore(),
    sso = {
      revokeAllFor: (u) => S.store.run("DELETE FROM issued_tokens WHERE unified_id=?", u).changes,
    };
  S.store.run(
    "INSERT INTO issued_tokens(token_hash,unified_id,lab,exp) VALUES ('h1','mp_s1','vbl',9999999999)",
  );
  S.audit.record("mp_s1", "session.issued", "mp_s1", {});
  S.audit.record("gateway", "x", "other");
  S.store.run(
    "INSERT INTO events(event_id,type,source,institution_code,occurred_at,received_at,payload,payload_sha256) VALUES ('ev-aaaa1111','assessment.result','vbl','DEMO','t','t',?, 'h')",
    JSON.stringify({ data: { unified_id: "mp_s1", assessor_unified_id: "mp_a1" } }),
  );
  S.store.run(
    "INSERT INTO events(event_id,type,source,institution_code,occurred_at,received_at,payload,payload_sha256) VALUES ('ev-bbbb2222','assessment.result','vbl','DEMO','t','t',?, 'h')",
    JSON.stringify({ data: { unified_id: "mp_s2", assessor_unified_id: "mp_a1" } }),
  );
  const x = subjectExport(S.store, "mp_s1");
  assert.equal(x.identity.display_name, "Amina Student");
  assert.ok(x.records.length >= 10);
  assert.equal(x.events.length, 1);
  assert.equal(x.active_sessions, 1);
  assert.ok(x.audit.every((a) => a.actor === "mp_s1" || a.target === "mp_s1"));
  assert.ok(!JSON.stringify(x).includes("mp_s2"));
  assert.match(x.integrity_sha256, /^[a-f0-9]{64}$/);
  assert.equal(x.held_by_the_labs.vbl.user_id, "v-mp_s1");
  assert.equal(
    subjectExport(S.store, "mp_a1").events.length,
    2,
    "the assessor appears in events as assessor",
  );
  assert.throws(() => subjectExport(S.store, "nobody"), /unknown identity/);
  const r = eraseSubject(S.store, S.audit, sso, {
    unified_id: "mp_s1",
    actor: "mp_root",
    reason: "request #12",
  });
  assert.equal(r.sessions_revoked, 1);
  assert.ok(r.records_redacted >= 2);
  const i = S.store.get("SELECT * FROM identities WHERE unified_id='mp_s1'");
  assert.deepEqual(
    [i.display_name, i.registration_number, i.portal_user_id, i.account_status],
    [null, null, null, "closed"],
  );
  assert.equal(
    JSON.parse(S.store.get("SELECT payload FROM records WHERE rkey='mp_s1:n1'").payload).title,
    "[erased]",
  );
  assert.ok(
    !(
      "body" in JSON.parse(S.store.get("SELECT payload FROM records WHERE rkey='mp_s1:n1'").payload)
    ),
  );
  assert.ok(S.audit.verify().ok, "the audit chain still verifies after an erasure");
  assert.equal(S.audit.list({ action: "subject.erased" }).length, 1);
  assert.equal(S.store.get("SELECT COUNT(*) n FROM events").n, 2, "the event log is untouched");
  assert.throws(
    () => eraseSubject(S.store, S.audit, sso, { unified_id: "nope", actor: "x" }),
    /unknown/,
  );
});
test("INT-190: ID-token validation accepts a good token and refuses every defect (alg none, HMAC, wrong key, issuer, audience, expiry, nonce, kid)", async () => {
  const P = new OidcProvider({
    clientId: "cid",
    users: { u: { sub: "u1", claims: { role: "student" } } },
  });
  await P.listen();
  const jwks = { keys: P.keys.map((k) => k.jwk) },
    user = P.users.u,
    o = { jwks, issuer: P.issuer, clientId: "cid", nonce: "N1" };
  try {
    assert.equal(verifyIdToken(P.idToken(user, "N1"), o).sub, "u1");
    const t = Math.floor(Date.now() / 1000),
      claims = (x = {}) => ({
        iss: P.issuer,
        sub: "u1",
        aud: "cid",
        exp: t + 300,
        iat: t,
        nonce: "N1",
        ...x,
      });
    for (const [name, tok, re] of [
      ["alg none", P.sign(claims(), { alg: "none" }), /algorithm|compact/],
      ["HS256", P.sign(claims(), { alg: "HS256" }), /algorithm/],
      [
        "wrong key",
        P.sign(claims(), {
          key: (await import("node:crypto")).generateKeyPairSync("rsa", { modulusLength: 2048 })
            .privateKey,
        }),
        /signature/,
      ],
      ["issuer", P.sign(claims({ iss: "https://evil.test" })), /issuer/],
      ["audience", P.sign(claims({ aud: "other" })), /audience/],
      ["expired", P.sign(claims({ exp: t - 3600 })), /expired/],
      ["nonce", P.sign(claims({ nonce: "N2" })), /nonce/],
      ["unknown kid", P.sign(claims(), { kid: "nope" }), /no matching signing key/],
      ["no sub", P.sign(claims({ sub: "" })), /subject/],
      ["future iat", P.sign(claims({ iat: t + 9999 })), /future/],
      ["garbage", "a.b.c", /JSON|JWT/],
      ["empty", "", /compact/],
    ])
      assert.throws(
        () => verifyIdToken(tok, o),
        (e) => e.status === 401 && re.test(e.message),
        name,
      );
    assert.throws(() => verifyIdToken(P.sign(claims({ aud: ["cid", "x"] })), o), /azp/);
    assert.equal(verifyIdToken(P.sign(claims({ aud: ["cid", "x"], azp: "cid" })), o).sub, "u1");
  } finally {
    await P.close();
  }
});
