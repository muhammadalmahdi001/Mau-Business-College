// Unit tests for the production-readiness additions (INT-128..INT-145). No processes: pure logic, in-memory store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SecretBox, rotate, inspect } from "../../integration/secrets/secretbox.mjs";
import { Metrics, routeClass } from "../../integration/observability/metrics.mjs";
import { Store } from "../../integration/identity-mapping/store.mjs";
import { Audit } from "../../integration/audit/audit.mjs";
import { EventBus, VtlPoller } from "../../integration/event-bus/bus.mjs";
import { loadConfig, assertProduction } from "../../integration/configuration/config.mjs";
import {
  issuePortalAssertion,
  verifyPortalAssertion,
} from "../../integration/portal/portal-sso.mjs";
import { validateEvent, runExamples } from "../../tools/contract-kit/validate.mjs";
import { VALID, INVALID } from "../../tools/contract-kit/build-examples.mjs";
import { hmacHex, signBody } from "../../shared/utilities/sig.mjs";
import { logger } from "../../shared/utilities/log.mjs";

const KEY = "k".repeat(40),
  quiet = logger("t", { level: "error", sink: () => {} });
const mk = (env = {}) => {
  const store = new Store(":memory:"),
    audit = new Audit(store),
    cfg = loadConfig({ MAU_EVENT_BASE_DELAY_MS: "1", ...env });
  return { store, audit, cfg };
};

test("INT-128 secret box: seal/open round trip, random IV, no key = passthrough, wrong key and tampering refused", () => {
  const b = new SecretBox(KEY),
    s1 = b.seal("hunter2-hunter2-hunter2"),
    s2 = b.seal("hunter2-hunter2-hunter2");
  assert.match(s1, /^enc:v1:/);
  assert.notEqual(s1, s2, "a fresh IV per value");
  assert.ok(!s1.includes("hunter2"));
  assert.equal(b.open(s1), "hunter2-hunter2-hunter2");
  assert.equal(b.seal(s1), s1, "sealing twice does not double-encrypt");
  assert.equal(new SecretBox(null).seal("plain"), "plain");
  assert.equal(new SecretBox(null).open("plain"), "plain");
  assert.throws(() => new SecretBox("x".repeat(40)).open(s1), /wrong key or tampered/);
  assert.throws(() => new SecretBox(null).open(s1), /MAU_SECRETS_KEY is not set/);
  const raw = Buffer.from(s1.slice(7), "base64");
  raw[raw.length - 1] ^= 1;
  assert.throws(() => b.open("enc:v1:" + raw.toString("base64")), /wrong key or tampered/);
});

test("INT-128 key rotation: plaintext -> sealed -> new key, atomically; inspect shows nothing in the clear", () => {
  const { store } = mk();
  const t = new Date().toISOString();
  store.run(
    "INSERT INTO subscriptions(name,url,secret,types,created_at) VALUES (?,?,?,?,?)",
    "portal",
    "http://x",
    "plain-subscriber-secret-1",
    '["service.health"]',
    t,
  );
  store.run(
    "INSERT INTO webhook_secrets(institution_id,institution_code,secret,updated_at) VALUES (?,?,?,?)",
    "i1",
    "DEMO",
    "plain-webhook-secret-123",
    t,
  );
  assert.equal(inspect(store).subscriptions.plaintext, 1);
  const a = new SecretBox(KEY),
    b = new SecretBox("n".repeat(40));
  assert.equal(rotate(store, new SecretBox(null), a).rotated, 2);
  assert.deepEqual(inspect(store), {
    subscriptions: { total: 1, sealed: 1, plaintext: 0 },
    webhook_secrets: { total: 1, sealed: 1, plaintext: 0 },
  });
  assert.ok(!JSON.stringify(store.all("SELECT * FROM subscriptions")).includes("plain-subscriber"));
  assert.equal(rotate(store, a, b).rotated, 2);
  assert.equal(
    b.open(store.get("SELECT secret FROM subscriptions").secret),
    "plain-subscriber-secret-1",
  );
  assert.throws(() => rotate(store, a, new SecretBox("z".repeat(40))), /wrong key/);
  assert.equal(
    b.open(store.get("SELECT secret FROM webhook_secrets").secret),
    "plain-webhook-secret-123",
    "a failed rotation changes nothing",
  );
});

test("INT-128 bus seals subscriber secrets at rest and still signs deliveries with the real secret", async () => {
  const { store, audit, cfg } = mk();
  let seen;
  const bus = new EventBus({
    cfg,
    store,
    audit,
    log: quiet,
    box: new SecretBox(KEY),
    fetchFn: async (u, o) => {
      seen = o;
      return { status: 200, arrayBuffer: async () => new ArrayBuffer(0) };
    },
  });
  bus.subscribe(
    {
      name: "portal",
      url: "http://127.0.0.1:1/hook",
      secret: "subscriber-secret-0123456789",
      types: ["service.health"],
    },
    "test",
  );
  assert.match(store.get("SELECT secret FROM subscriptions").secret, /^enc:v1:/);
  bus.publish({
    event_id: "health-0001",
    type: "service.health",
    version: "v1",
    source: "gateway",
    occurred_at: new Date().toISOString(),
    institution_code: "DEMO",
    data: { service: "vtl", status: "up" },
  });
  assert.equal((await bus.tick()).delivered, 1);
  assert.equal(
    seen.headers["X-Mau-Signature"],
    hmacHex("subscriber-secret-0123456789", `${seen.headers["X-Mau-Timestamp"]}.${seen.body}`),
  );
  assert.ok(
    !JSON.stringify(bus.listSubscriptions()).includes("subscriber-secret"),
    "the listing never returns a secret",
  );
});

test("INT-129 metrics: fixed label vocabulary, histogram buckets, no personal data in any label", () => {
  const m = new Metrics();
  m.observe("/api/v1/integration/auth/login", 200, 0.02);
  m.observe("/api/v1/integration/auth/login", 401, 0.3);
  m.observe("/vtl/app.js", 200, 0.001);
  m.observe("/app", 503, 6);
  m.inc("mau_publisher_runs_total", { publisher: "vbl", outcome: "ok" });
  const out = m.render({ mau_events: { help: "Events.", samples: [[{}, 5]] } });
  assert.match(out, /mau_http_requests_total\{route="integration_api",status="2xx"\} 1/);
  assert.match(out, /status="4xx"\} 1/);
  assert.match(out, /route="vtl"/);
  assert.match(out, /route="vbl",status="5xx"\} 1/);
  assert.match(
    out,
    /mau_http_request_duration_seconds_bucket\{route="integration_api",le="\+Inf"\} 2/,
  );
  assert.match(out, /mau_publisher_runs_total\{publisher="vbl",outcome="ok"\} 1/);
  assert.match(out, /^mau_events 5$/m);
  assert.ok(
    !/login|@|token/i.test(
      out
        .split("\n")
        .filter((l) => !l.startsWith("#"))
        .join("\n")
        .replace(/integration_api/g, ""),
    ),
    "route classes only: the login path is not a label",
  );
  assert.deepEqual(
    [
      "/api/v1/vtl/x",
      "/vtl/",
      "/health/live",
      "/platform/x.js",
      "/metrics",
      "/app",
      "/api/v1/vbl/auth/me",
    ].map(routeClass),
    ["vtl", "vtl", "health", "platform_pages", "metrics", "vbl", "vbl"],
  );
});

test("INT-135 portal assertion: valid, expired, wrong secret, tampered, bad claims, over-long lifetime all decided correctly", () => {
  const S = "s".repeat(40),
    now = Date.now(),
    exp = (n) => Math.floor(now / 1000) + n,
    base = { expiresAt: exp(300), nonce: "nonce-12345678", portalStudentId: "P-1" };
  assert.equal(
    verifyPortalAssertion(issuePortalAssertion(base, S), S, { now }).portalStudentId,
    "P-1",
  );
  const bad = (claims, secret = S, re) =>
    assert.throws(
      () => verifyPortalAssertion(issuePortalAssertion(claims, secret), S, { now }),
      re,
    );
  bad({ ...base, expiresAt: exp(-1) }, S, /expired/);
  bad(base, "x".repeat(40), /signature invalid/);
  bad({ ...base, iss: "someone-else" }, S, /issuer or audience/);
  bad({ ...base, aud: "other" }, S, /issuer or audience/);
  bad({ ...base, nonce: "short" }, S, /nonce/);
  bad({ ...base, portalTrainerId: "T-1" }, S, /exactly one/);
  bad({ expiresAt: exp(300), nonce: "nonce-12345678" }, S, /exactly one/);
  bad({ ...base, expiresAt: exp(3600) }, S, /15 minutes/);
  assert.throws(() => verifyPortalAssertion("abc", S), /malformed/);
  assert.throws(() => verifyPortalAssertion(issuePortalAssertion(base, S), ""), /not configured/);
  const t = issuePortalAssertion(base, S),
    [p, g] = t.split(".");
  assert.throws(
    () =>
      verifyPortalAssertion(
        `${Buffer.from(JSON.stringify({ ...base, portalStudentId: "P-2" })).toString("base64url")}.${g}`,
        S,
        { now },
      ),
    /signature invalid/,
  );
});

test("INT-138 contract kit: every shipped example behaves as the contract requires, and the kit agrees with the real bus validator", () => {
  const r = runExamples();
  assert.equal(r.length, Object.keys(VALID).length + Object.keys(INVALID).length);
  assert.deepEqual(
    r.filter((x) => !x.pass),
    [],
  );
  const { store, audit, cfg } = mk(),
    bus = new EventBus({ cfg, store, audit, log: quiet });
  for (const [k, v] of Object.entries(VALID))
    assert.doesNotThrow(
      () => bus.validate(v),
      `valid example ${k} must pass the gateway's own validator`,
    );
  const schemaLevel = [
    "evidence-short-hash",
    "extra-property",
    "unknown-event-type",
    "wrong-contract-version",
    "missing-institution",
  ];
  for (const k of schemaLevel)
    assert.throws(
      () => bus.validate(INVALID[k]),
      undefined,
      `invalid example ${k} must fail the gateway's own validator`,
    );
  assert.equal(
    validateEvent(VALID["assessment.result"], { source: "vbl" }).ok,
    false,
    "source header must equal envelope source",
  );
  const raw = JSON.stringify(VALID["service.health"]),
    s = signBody("q".repeat(32), raw);
  assert.equal(
    validateEvent(VALID["service.health"], {
      signature: {
        secret: "q".repeat(32),
        timestamp: s.timestamp,
        signature: s.signature,
        rawBody: raw,
      },
    }).ok,
    true,
  );
  assert.equal(
    validateEvent(VALID["service.health"], {
      signature: {
        secret: "q".repeat(32),
        timestamp: s.timestamp,
        signature: "f".repeat(64),
        rawBody: raw,
      },
    }).ok,
    false,
  );
});

test("config: new switches validate, production refuses unsafe combinations, and a configuration that was valid before is still valid", () => {
  const good = {
    NODE_ENV: "production",
    MAU_PUBLIC_URL: "https://vbl.mau.ac.ke",
    ...Object.fromEntries(
      [
        "MAU_VTL_PORTAL_JWT_SECRET",
        "MAU_VTL_PORTAL_SECRET",
        "MAU_EVENT_SECRET_VBL",
        "MAU_EVENT_SECRET_VTL",
        "MAU_EVENT_SECRET_PORTAL",
        "MAU_VBL_WEBHOOK_SECRET",
      ].map((k) => [k, "p".repeat(40)]),
    ),
  };
  assert.deepEqual(
    assertProduction(loadConfig(good)),
    [],
    "unchanged production configuration still passes",
  );
  const miss = (extra) => assertProduction(loadConfig({ ...good, ...extra })).join(" | ");
  assert.match(miss({ MAU_LOGIN_MODE: "portl" }), /MAU_LOGIN_MODE must be one of/);
  assert.equal(loadConfig({ MAU_LOGIN_MODE: "portl" }).loginMode, "gateway");
  assert.match(miss({ MAU_LOGIN_MODE: "portal" }), /MAU_PORTAL_SSO_SECRET/);
  assert.deepEqual(
    assertProduction(
      loadConfig({ ...good, MAU_LOGIN_MODE: "portal", MAU_PORTAL_SSO_SECRET: "z".repeat(40) }),
    ),
    [],
  );
  assert.match(miss({ MAU_REQUIRE_SECRETS_KEY: "1" }), /MAU_SECRETS_KEY/);
  assert.deepEqual(
    assertProduction(
      loadConfig({ ...good, MAU_REQUIRE_SECRETS_KEY: "1", MAU_SECRETS_KEY: "k".repeat(40) }),
    ),
    [],
  );
  assert.match(miss({ MAU_PUBLISH_VBL: "1" }), /needs MAU_VBL_SERVICE_ACCOUNTS/);
  assert.match(miss({ MAU_VBL_SERVICE_ACCOUNTS: "not json" }), /JSON array/);
  assert.deepEqual(
    assertProduction(
      loadConfig({
        ...good,
        MAU_PUBLISH_VBL: "1",
        MAU_VBL_SERVICE_ACCOUNTS: '[{"email":"svc@x.test","password":"pw"}]',
      }),
    ),
    [],
  );
  assert.match(
    miss({ MAU_PORTAL_STANDIN: "1" }),
    /demo portal stand-in/,
    "PRD-DAT-05: demo settings cannot run in production",
  );
  const c = loadConfig({});
  assert.equal(c.loginMode, "gateway");
  assert.equal(c.publisher.vbl.enabled, false);
  assert.equal(c.bus.pollIntervalMs, 15000);
  assert.equal(c.requireUnitRef, false);
});

test("INT-136 VTL poller: outage is counted and backs off, nothing lost or repeated across recovery, cursor can be repaired", async () => {
  const { store, audit, cfg } = mk(),
    bus = new EventBus({ cfg, store, audit, log: quiet });
  const evs = [
    { seq: 1, id: "e1", type: "file.opened", actor: "u1", at: "2026-01-01T00:00:00Z", data: {} },
    { seq: 2, id: "e2", type: "file.opened", actor: "u1", at: "2026-01-01T00:00:01Z", data: {} },
  ];
  let mode = "down",
    seenAfter = [];
  const f = async (url) => {
    seenAfter.push(+new URL(url).searchParams.get("after"));
    if (mode === "down") throw new Error("ECONNREFUSED");
    if (mode === "500") return { status: 500 };
    return {
      status: 200,
      json: async () => ({ events: evs.filter((e) => e.seq > seenAfter.at(-1)), head: 2 }),
    };
  };
  const p = new VtlPoller({
    cfg,
    store,
    bus,
    audit,
    log: quiet,
    registry: { mark() {} },
    fetchFn: f,
  });
  assert.equal((await p.pollOnce()).ok, false);
  mode = "500";
  assert.equal((await p.pollOnce()).reason, "vtl_http_500");
  assert.equal(p.failures, 2);
  assert.equal(p.stats.failures, 2);
  assert.equal(p.cursor(), 0, "cursor did not move while VTL was unavailable");
  mode = "up";
  const r1 = await p.pollOnce();
  assert.deepEqual([r1.ok, r1.stored, r1.cursor], [true, 2, 2]);
  assert.equal(p.failures, 0, "a good poll resets the back-off");
  const r2 = await p.pollOnce();
  assert.deepEqual([r2.ok, r2.stored], [true, 0], "nothing repeated");
  assert.equal(store.get("SELECT COUNT(*) n FROM records WHERE kind='vtl_event'").n, 2);
  assert.equal(p.repairCursor(0, "admin").previous, 2);
  const r3 = await p.pollOnce();
  assert.equal(
    r3.stored,
    0,
    "replaying from a repaired cursor is idempotent (raw records are unique per VTL event id)",
  );
  assert.throws(() => p.repairCursor(-1), /whole number/);
  assert.throws(() => p.repairCursor("abc"), /whole number/);
  assert.equal(
    store.get("SELECT COUNT(*) n FROM audit_log WHERE action='poller.cursor_repaired'").n,
    1,
  );
});
