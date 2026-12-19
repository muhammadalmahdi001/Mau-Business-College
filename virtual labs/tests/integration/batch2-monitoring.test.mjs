// INT-177 (alerts), INT-178 (metrics v2), INT-203 (rotation exercised), INT-167: against a REAL stack.
// Also covers: INT-164 (reject-reason and clock-skew metrics are among the metrics checked against the alert rules).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { startStack, PW, ROOT, envelope } from "../helpers/stack.mjs";
import { startLite } from "../helpers/lite.mjs";
import { RULES, referencedMetrics } from "../../tools/ops/alerts.mjs";
import { hmacHex, signBody } from "../../shared/utilities/sig.mjs";
import { issuePortalAssertion } from "../../integration/portal/portal-sso.mjs";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const TOKEN = "m".repeat(40),
  SSO = "monitor-sso-secret-".padEnd(48, "x"),
  STEP = "monitor-step-secret-".padEnd(48, "x");
let S;
before(async () => {
  S = await startStack({
    env: {
      MAU_METRICS_TOKEN: TOKEN,
      MAU_LOGIN_RATE: "5",
      MAU_AUDIT_CHECK_TTL_SEC: "0",
      MAU_STEPUP: "1",
      MAU_STEPUP_SECRET: STEP,
      MAU_PORTAL_SSO_SECRET: SSO,
      MAU_LOGIN_MODE: "both",
      MAU_HEALTH_INTERVAL_MS: "300",
    },
  });
});
after(async () => {
  await S.stop();
});
const scrape = async () => (await S.call("/metrics", { token: TOKEN })).text;
const value = (text, name, labels = {}) => {
  const re = new RegExp(`^${name}(\\{([^}]*)\\})? (-?[\\d.e+-]+)$`, "gm");
  let m;
  while ((m = re.exec(text))) {
    const got = Object.fromEntries(
      [...(m[2] || "").matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]),
    );
    if (Object.entries(labels).every(([k, v]) => got[k] === v)) return +m[3];
  }
  return undefined;
};
// a deliberately small evaluator for the plain-comparison rules (no rate()/increase(): those need a time series, which only Prometheus has)
function fires(rule, text) {
  let m = /^absent\((\w+)\)$/.exec(rule.expr);
  if (m) return value(text, m[1]) === undefined;
  m = /^(abs\()?(\w+)(\{([^}]*)\})?\)?\s*(==|>=|>|<=|<)\s*([\d.]+)$/.exec(rule.expr);
  if (!m) return null;
  const labels = Object.fromEntries(
      [...(m[4] || "").matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]),
    ),
    re = new RegExp(`^${m[2]}(\\{([^}]*)\\})? (-?[\\d.e+-]+)$`, "gm");
  let x;
  while ((x = re.exec(text))) {
    const got = Object.fromEntries(
      [...(x[2] || "").matchAll(/(\w+)="([^"]*)"/g)].map((y) => [y[1], y[2]]),
    );
    if (!Object.entries(labels).every(([k, v]) => got[k] === v)) continue;
    const v = m[1] ? Math.abs(+x[3]) : +x[3],
      n = +m[6];
    if ({ "==": v === n, ">=": v >= n, ">": v > n, "<=": v <= n, "<": v < n }[m[5]]) return true;
  }
  return false;
}
test("INT-177: every metric named by an alert rule or dashboard panel exists in a live gateway's /metrics after normal use and a few provoked incidents", async () => {
  for (let i = 0; i < 8; i++)
    await S.call("/api/v1/integration/auth/login", {
      method: "POST",
      body: { email: "student@demo.test", password: "Wrong-Password-1" },
    }); // login failures + rate limiting
  await S.call("/api/v1/integration/auth/login", {
    method: "POST",
    raw: JSON.stringify({ email: "a@b.co", password: "x".repeat(100000) }),
    headers: { "Content-Type": "application/json" },
  }); // oversized body
  await S.call("/api/v1/integration/events", {
    method: "POST",
    headers: {
      "X-Mau-Source": "vbl",
      "X-Mau-Timestamp": String(Math.floor(Date.now() / 1000)),
      "X-Mau-Signature": "0".repeat(64),
    },
    body: envelope("service.health", { service: "vbl", status: "up" }),
  });
  await new Promise((r) => setTimeout(r, 700));
  const text = await scrape(),
    missing = referencedMetrics().filter(
      (m) => value(text, m) === undefined && !new RegExp(`^${m}[ {]`, "m").test(text),
    );
  assert.deepEqual(missing, [], `metrics referenced by alert rules but not exported: ${missing}`);
  assert.match(text, /mau_rate_limited_total\{limiter="login"\}/);
  assert.match(text, /mau_event_rejected_total\{reason="signature"\} 1/);
  assert.match(text, /mau_abuse_refused_total\{kind="too_large"\}/);
  assert.match(text, /mau_signin_queue\{state="waiting"\} 0/);
  assert.ok(
    !/@|unified_id|mp_/.test(text.replace(/mau_[a-z_]+/g, "")),
    "no personal data in metric names or labels",
  );
});
test("INT-177: in simulated incidents the exact metric each rule watches changes as the rule expects (the alert ENGINE itself needs Prometheus: not executed here)", async () => {
  S.gw.reload({ MAU_LOGIN_RATE: "1000" }); // the first test deliberately exhausted the login limiter
  const rule = (n) => RULES.find((r) => r.alert === n);
  let t = await scrape();
  assert.equal(fires(rule("MauGatewayAbsent"), t), false);
  assert.equal(fires(rule("MauLabDown"), t), false);
  assert.equal(fires(rule("MauAuditChainBroken"), t), false);
  assert.equal(fires(rule("MauDeadLetters"), t), false);
  await S.kill("vtl");
  await new Promise((r) => setTimeout(r, 1800));
  t = await scrape();
  assert.equal(
    fires(rule("MauLabDown"), t),
    true,
    'VTL down -> mau_service_up{service="vtl"} == 0',
  );
  assert.equal(value(t, "mau_service_up", { service: "vbl" }), 1);
  const now = new Date().toISOString(),
    old = new Date(Date.now() - 3600000).toISOString();
  S.gw.store.run(
    "INSERT INTO events(event_id,type,source,institution_code,occurred_at,received_at,payload,payload_sha256) VALUES ('ev-incident-1','service.health','vbl','DEMO',?,?,'{}','h')",
    old,
    old,
  );
  const seq = S.gw.store.get("SELECT seq FROM events WHERE event_id='ev-incident-1'").seq;
  for (const n of ["sub-x", "sub-y"])
    S.gw.store.run(
      "INSERT INTO subscriptions(name,url,secret,types,active,created_at) VALUES (?,?,?,?,1,?)",
      n,
      "http://127.0.0.1:9/none",
      "s".repeat(40),
      '["service.health"]',
      now,
    );
  S.gw.store.run(
    "INSERT INTO deliveries(event_seq,subscription,status,attempts,next_attempt_at) VALUES (?,?,?,?,?)",
    seq,
    "sub-x",
    "dead",
    6,
    now,
  );
  S.gw.store.run(
    "INSERT INTO deliveries(event_seq,subscription,status,attempts,next_attempt_at) VALUES (?,?,?,?,?)",
    seq,
    "sub-y",
    "pending",
    0,
    old,
  );
  t = await scrape();
  assert.equal(fires(rule("MauDeadLetters"), t), true, "a dead letter");
  assert.equal(fires(rule("MauEventLagHigh"), t), true, "an old pending delivery");
  S.gw.store.db.exec("DROP TRIGGER audit_append_only");
  S.gw.store.run(
    "UPDATE audit_log SET action='forged' WHERE seq=(SELECT MIN(seq) FROM audit_log WHERE seq>1)",
  );
  t = await scrape();
  assert.equal(
    fires(rule("MauAuditChainBroken"), t),
    true,
    "a tampered audit row breaks the chain",
  );
  const skew = 'mau_clock_skew_seconds{service="vbl"} 400\n';
  assert.equal(fires(rule("MauClockSkew"), t + skew), true, "a skew above 150 s");
  assert.equal(fires(rule("MauReplayStoreFilling"), t + "mau_replay_nonces 190000\n"), true);
  assert.equal(
    fires(rule("MauPollerFailing"), t + "mau_vtl_poller_consecutive_failures 5\n"),
    true,
  );
});
test("INT-203 / INT-167: hot rotation of the step-up secret and the portal SSO secret on the RUNNING gateway: old values stop working immediately, nothing restarts", async () => {
  S.gw.reload({ MAU_LOGIN_RATE: "1000" });
  const root = (await S.login("root@demo.test")).json,
    port = S.gw.server.address().port,
    t = (k) => ({ token: root.vbl.token, ...k });
  const g1 = (
    await S.call("/api/v1/integration/auth/step-up", {
      method: "POST",
      body: { email: "root@demo.test", password: PW },
      token: root.vbl.token,
    })
  ).json.grant;
  const useGrant = (g) =>
    S.call("/api/v1/integration/sessions/revoke", {
      method: "POST",
      body: { unified_id: "mp_nobody" },
      token: root.vbl.token,
      headers: { "X-Mau-Stepup": g },
    });
  assert.equal(
    (await useGrant(g1)).status,
    404,
    "a valid grant passes the step-up check (the unknown identity then 404s)",
  );
  const newStep = "rotated-step-secret-".padEnd(48, "y"),
    newSso = "rotated-sso-secret-".padEnd(48, "z"),
    r = S.gw.reload({ MAU_STEPUP_SECRET: newStep, MAU_PORTAL_SSO_SECRET: newSso });
  assert.ok(r.changed.includes("MAU_STEPUP_SECRET") && r.changed.includes("MAU_PORTAL_SSO_SECRET"));
  assert.equal(S.gw.server.address().port, port, "same port");
  assert.equal(
    (await useGrant(g1)).status,
    403,
    "the grant signed with the old secret is refused at once",
  );
  const g2 = (
    await S.call("/api/v1/integration/auth/step-up", {
      method: "POST",
      body: { email: "root@demo.test", password: PW },
      token: root.vbl.token,
    })
  ).json.grant;
  assert.equal((await useGrant(g2)).status, 404, "a grant under the new secret works");
  const old = issuePortalAssertion(
      {
        expiresAt: Math.floor(Date.now() / 1000) + 300,
        nonce: "n-old-1234567890",
        portalStudentId: "P1",
      },
      SSO,
    ),
    fresh = issuePortalAssertion(
      {
        expiresAt: Math.floor(Date.now() / 1000) + 300,
        nonce: "n-new-1234567890",
        portalStudentId: "P2",
      },
      newSso,
    );
  const a = await S.call("/api/v1/integration/auth/portal-sso", {
      method: "POST",
      body: { assertion: old },
    }),
    b = await S.call("/api/v1/integration/auth/portal-sso", {
      method: "POST",
      body: { assertion: fresh },
    });
  assert.equal(a.status, 401, "an assertion under the old secret is refused by the gateway itself");
  assert.notEqual(
    b.json?.error,
    a.json?.error,
    "the new secret passes the gateway check (VBL, still on the old secret, is the next to refuse: a coordinated change)",
  );
  assert.ok(
    (await S.call("/api/v1/integration/me", t({}))).status === 200,
    "the signed-in session is unaffected",
  );
  assert.ok(S.gw.audit.list({ action: "stepup.granted" }).length >= 2);
});
test("INT-203: rotating the AT-REST key with tools/ops/secrets.mjs keeps stored webhook secrets usable by a gateway started with the new key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rot-")),
    db = join(dir, "i.db"),
    A = "key-A-".padEnd(48, "a"),
    B = "key-B-".padEnd(48, "b"),
    hook = "per-institution-hook-secret-".padEnd(48, "h");
  const L0 = await startLite({ env: { MAU_INTEGRATION_DB: db } });
  L0.gw.store.run(
    "INSERT INTO webhook_secrets(institution_id,institution_code,secret,updated_at) VALUES ('inst-1','DEMO',?,?)",
    hook,
    new Date().toISOString(),
  );
  await L0.stop();
  const cli = (args, env) =>
      spawnSync(process.execPath, ["tools/ops/secrets.mjs", ...args], {
        cwd: ROOT,
        encoding: "utf8",
        env: { ...process.env, MAU_INTEGRATION_DB: db, ...env },
      }),
    plain = () =>
      String(
        JSON.parse(
          cli(["inspect"], {})
            .stdout.split("\n")
            .filter((l) => !/Warn|trace-warn/.test(l))
            .join("\n"),
        ).webhook_secrets.plaintext,
      );
  assert.equal(plain(), "1");
  assert.equal(cli(["seal"], { MAU_SECRETS_KEY: A }).status, 0);
  assert.equal(plain(), "0", "sealed: no plaintext left");
  assert.ok(!readFileSync(db).includes(hook), "the secret is not in the database file");
  const rot = cli(["rotate"], { MAU_SECRETS_KEY_OLD: A, MAU_SECRETS_KEY: B });
  assert.equal(rot.status, 0, rot.stderr);
  assert.equal(
    cli(["rotate"], { MAU_SECRETS_KEY_OLD: A, MAU_SECRETS_KEY: B }).status !== 0,
    true,
    "rotating again with the wrong old key fails and changes nothing",
  );
  const L1 = await startLite({ env: { MAU_INTEGRATION_DB: db, MAU_SECRETS_KEY: B } });
  try {
    const body = JSON.stringify({
        id: "wh-rot-1",
        type: "invoice.paid",
        institution_id: "inst-1",
        entity: "invoice",
        entity_id: "x",
      }),
      ts = Math.floor(Date.now() / 1000);
    const r1 = await L1.call("/api/v1/integration/ingest/vbl", {
      method: "POST",
      headers: {
        "X-VBL-Signature": `t=${ts},v1=${hmacHex(hook, `${ts}.${body}`)}`,
        "Content-Type": "application/json",
      },
      raw: body,
    });
    assert.equal(r1.status, 202, JSON.stringify(r1.json));
  } finally {
    await L1.stop();
  }
  const L2 = await startLite({ env: { MAU_INTEGRATION_DB: db, MAU_SECRETS_KEY: A } });
  try {
    const body = JSON.stringify({
        id: "wh-rot-2",
        type: "invoice.paid",
        institution_id: "inst-1",
        entity: "invoice",
        entity_id: "x",
      }),
      ts = Math.floor(Date.now() / 1000);
    const r2 = await L2.call("/api/v1/integration/ingest/vbl", {
      method: "POST",
      headers: {
        "X-VBL-Signature": `t=${ts},v1=${hmacHex(hook, `${ts}.${body}`)}`,
        "Content-Type": "application/json",
      },
      raw: body,
    });
    assert.notEqual(r2.status, 202, "the old key can no longer read the secret");
  } finally {
    await L2.stop();
  }
});
