// INT-134, 135, 137, 139..145: portal-issued sign-in, account lifecycle, portal simulator, unit-list rule, official-vs-lab results,
// session hand-off, outage page, status feed, security headers. REAL VBL and VTL processes.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startStack } from "../helpers/stack.mjs";
import { PortalSim } from "../../tools/portal-simulator/portal-sim.mjs";
import { issuePortalAssertion } from "../../integration/portal/portal-sso.mjs";
import { createGateway } from "../../integration/gateway/gateway.mjs";
import { envelope } from "../helpers/stack.mjs";

const SSO = "portal-sso-secret-".padEnd(48, "x"),
  API = "/api/v1/integration";
let S, sim, stu;
const ok = (r, s = 200) =>
  assert.equal(r.status, s, JSON.stringify(r.json ?? r.body ?? r.text).slice(0, 300));
before(async () => {
  S = await startStack({
    vblEnv: { PORTAL_SSO_SECRET: SSO, VBL_DEFAULT_INSTITUTION_CODE: "DEMO" },
    env: {
      MAU_LOGIN_MODE: "both",
      MAU_PORTAL_SSO_SECRET: SSO,
      MAU_HANDOFF_TTL_SEC: "2",
      MAU_PORTAL_LOGIN_URL: "https://portal.example/login",
    },
  });
  sim = new PortalSim({
    gatewayUrl: S.base,
    eventSecret: S.sec.por,
    ssoSecret: SSO,
    institution: "DEMO",
  });
});
after(async () => {
  await S.stop();
});

test('PRT-02: a portal assertion signs a learner into BOTH labs through their native connectors; gateway login still works in "both" mode', async () => {
  const r = await sim.signIn({ studentId: "PORTAL-STU-1", registrationNumber: "REG/2026/777" });
  ok(r);
  stu = r.body;
  assert.equal(stu.unified.role, "student");
  assert.equal(stu.vtl.access, true);
  ok(await S.call("/api/v1/vbl/auth/me", { token: stu.vbl.token }));
  ok(await S.call("/api/v1/vtl/workspace", { token: stu.vtl.token }));
  assert.equal(
    S.gw.store.get(
      "SELECT portal_user_id p FROM identities WHERE unified_id=?",
      stu.unified.unified_id,
    ).p,
    "PORTAL-STU-1",
    "portal id bound to the identity",
  );
  ok(await S.login("student@demo.test"));
  const mode = (await S.call(`${API}/auth/mode`)).json;
  assert.deepEqual(
    [mode.login_mode, mode.portal_login_url, mode.environment],
    ["both", "https://portal.example/login", "development"],
  );
});

test("PRT-02: replayed, expired, forged and unmapped-trainer assertions are refused with the right status", async () => {
  const a = sim.assertion({ studentId: "PORTAL-STU-2" }),
    post = (assertion) => S.call(`${API}/auth/portal-sso`, { method: "POST", body: { assertion } });
  ok(await post(a));
  assert.equal((await post(a)).status, 409, "one-time use is enforced by VBL");
  assert.equal((await post(sim.assertion({ studentId: "PORTAL-STU-3", ttlSec: -5 }))).status, 401);
  assert.equal(
    (
      await post(
        issuePortalAssertion(
          {
            expiresAt: Math.floor(Date.now() / 1000) + 60,
            nonce: "forged-nonce-1",
            portalStudentId: "X",
          },
          "wrong-secret".repeat(4),
        ),
      )
    ).status,
    401,
  );
  assert.equal((await post(sim.assertion({ trainerId: "PORTAL-TRN-UNMAPPED" }))).status, 403);
  assert.equal((await post("garbage")).status, 401);
  assert.equal((await S.call(`${API}/auth/portal-sso`, { method: "POST", body: {} })).status, 400);
});

test("PRT-07: a portal suspension ends the learner's session in both labs and on the platform at once; reactivation allows a new sign-in", async () => {
  const uid = stu.unified.unified_id;
  ok(await S.call(`${API}/me`, { token: stu.vbl.token }));
  const r = await sim.suspend(uid);
  assert.equal(r.status, 202, JSON.stringify(r.body));
  assert.equal(
    (await S.call(`${API}/me`, { token: stu.vbl.token })).status,
    403,
    "platform APIs refuse immediately",
  );
  assert.equal(
    (await S.call("/api/v1/vbl/auth/me", { token: stu.vbl.token })).status,
    401,
    "VBL traffic through the gateway refused",
  );
  assert.equal((await S.call("/app", { token: stu.vbl.token })).status, 401);
  assert.equal(
    (await S.call("/api/v1/vtl/workspace", { token: stu.vtl.token })).status,
    401,
    "VTL token refused",
  );
  assert.equal(
    (
      await S.call(`${API}/auth/portal-sso`, {
        method: "POST",
        body: { assertion: sim.assertion({ studentId: "PORTAL-STU-1" }) },
      })
    ).status,
    403,
    "cannot sign in while suspended",
  );
  assert.ok(
    S.gw.store.get("SELECT COUNT(*) n FROM audit_log WHERE action='identity.lifecycle_applied'")
      .n >= 1,
  );
  assert.equal((await sim.reactivate(uid)).status, 202);
  const again = await sim.signIn({ studentId: "PORTAL-STU-1" });
  ok(again);
  ok(await S.call("/api/v1/vtl/workspace", { token: again.body.vtl.token }));
  stu = again.body;
});

test("PRT-07: closing an identity is final: later events and sign-in are refused", async () => {
  const s = await sim.signIn({ studentId: "PORTAL-STU-CLOSE" });
  ok(s);
  const uid = s.body.unified.unified_id;
  assert.equal((await sim.close(uid)).status, 202);
  assert.equal((await S.call(`${API}/me`, { token: s.body.vbl.token })).status, 403);
  assert.equal(
    (await sim.reactivate(uid)).status,
    422,
    "a closed identity cannot be reactivated by an event",
  );
  assert.equal((await sim.signIn({ studentId: "PORTAL-STU-CLOSE" })).status, 403);
});

test("PRT-01: the portal simulator runs a full rehearsal against the real contracts and the gateway accepts every step", async () => {
  const run = await sim.scenario({
    unifiedId: stu.unified.unified_id,
    programme: "SIM-PROG",
    cohort: "SIM-C1",
    unit: "SIM-U1",
  });
  assert.deepEqual(
    run.steps.filter((s) => !s.ok),
    [],
    JSON.stringify(run.steps),
  );
  assert.equal(run.steps.length, 5);
  const refs = (
    await S.call(`${API}/data/reference`, {
      token: (await S.login("root@demo.test")).json.vbl.token,
    })
  ).json.items.map((x) => x.data.code);
  for (const c of ["SIM-PROG", "SIM-C1", "SIM-U1"]) assert.ok(refs.includes(c), c);
  const replay = sim.signed(
    sim.envelope("service.health", { service: "vtl", status: "up" }, { id: "sim-replay-0001" }),
  );
  const send = () =>
    S.call(`${API}/events`, { method: "POST", headers: replay.headers, raw: replay.body });
  assert.equal((await send()).status, 202);
  assert.equal((await send()).status, 409, "same signature twice = replay");
});

test("PRT-06: official grades from the portal and lab results are returned apart and labelled", async () => {
  const uid = stu.unified.unified_id;
  assert.equal(
    (
      await S.publish(
        "vtl",
        envelope(
          "assessment.result",
          {
            unified_id: uid,
            source_assessment_id: "LAB-PRACTICE-1",
            result_kind: "practice",
            score: 5,
            max_score: 10,
            official: false,
          },
          { source: "vtl" },
        ),
      )
    ).status,
    202,
  );
  const r = (await S.call(`${API}/results/mine`, { token: stu.vbl.token })).json;
  assert.ok(r.official.length >= 1 && r.official.every((x) => x.source === "portal"));
  assert.ok(r.lab.some((x) => x.kind === "practice" && x.source === "vtl"));
  assert.ok(!r.official.some((x) => x.kind === "practice"));
  assert.match(r.note, /Only the main portal/);
  const other = (await S.login("student@demo.test")).json.vbl.token;
  assert.ok(
    !(await S.call(`${API}/results/mine`, { token: other })).json.official.some((x) =>
      x.key.includes("grade"),
    ),
    "a learner sees only their own results",
  );
  assert.equal((await S.call(`${API}/results/mine`)).status, 401);
});

test("UXA-03: one-time hand-off code opens a second tab signed in; single use, expires, never accepts a dead session", async () => {
  const hd = { "X-VTL-Token": stu.vtl.token },
    mint = () =>
      S.call(`${API}/auth/handoff`, { method: "POST", token: stu.vbl.token, headers: hd });
  const c = await mint();
  ok(c);
  assert.equal(c.json.expires_in, 2);
  assert.ok(c.json.code.length >= 32);
  const red = await S.call(`${API}/auth/handoff/redeem`, {
    method: "POST",
    body: { code: c.json.code },
  });
  ok(red);
  assert.equal(red.json.vbl_token, stu.vbl.token);
  assert.equal(red.json.vtl_token, stu.vtl.token);
  assert.equal(
    (await S.call(`${API}/auth/handoff/redeem`, { method: "POST", body: { code: c.json.code } }))
      .status,
    410,
    "second use refused",
  );
  const late = (await mint()).json.code;
  await new Promise((r) => setTimeout(r, 2300));
  assert.equal(
    (await S.call(`${API}/auth/handoff/redeem`, { method: "POST", body: { code: late } })).status,
    410,
    "expired",
  );
  assert.equal(
    (await S.call(`${API}/auth/handoff/redeem`, { method: "POST", body: { code: "made-up" } }))
      .status,
    410,
  );
  assert.equal((await S.call(`${API}/auth/handoff`, { method: "POST" })).status, 401);
  const dying = (await mint()).json.code;
  await S.call(`${API}/auth/logout`, { method: "POST", token: stu.vbl.token, headers: hd });
  assert.equal(
    (await S.call(`${API}/auth/handoff/redeem`, { method: "POST", body: { code: dying } })).status,
    401,
    "session ended before use",
  );
  stu = (await sim.signIn({ studentId: "PORTAL-STU-1" })).body;
});

test("UXA-04: /auth/session reports when each token expires so the shell can warn before expiry", async () => {
  const s = (
    await S.call(`${API}/auth/session`, {
      token: stu.vbl.token,
      headers: { "X-VTL-Token": stu.vtl.token },
    })
  ).json;
  assert.ok(Date.parse(s.vbl_expires_at) > Date.now());
  assert.ok(s.vtl_expires_at === null || Date.parse(s.vtl_expires_at) > Date.now());
});

test("SEC-05: gateway pages and API answers carry the extra security headers; lab CSPs are untouched", async () => {
  const home = await S.call("/");
  assert.equal(home.headers.get("cross-origin-opener-policy"), "same-origin");
  assert.match(home.headers.get("permissions-policy"), /camera=\(\)/);
  assert.match(home.headers.get("content-security-policy"), /default-src 'none'/);
  const api = await S.call(`${API}/auth/mode`);
  assert.equal(api.headers.get("cross-origin-resource-policy"), "same-origin");
  assert.match(api.headers.get("permissions-policy"), /microphone=\(\)/);
  const app = await S.call("/app");
  assert.equal(app.status, 200);
  assert.ok(!app.headers.get("cross-origin-opener-policy"), "VBL page headers are not rewritten");
});

test("OPS-12: status feed (JSON and RSS) reflects real health, and lists an outage as an incident", async () => {
  const j = (await S.call("/health/feed")).json;
  assert.equal(j.status, "up");
  assert.deepEqual(j.incidents, []);
  assert.ok("consecutive_failures" in j.vtl_poller);
  await S.kill("vtl");
  await new Promise((r) => setTimeout(r, 1500));
  const j2 = (await S.call("/health/feed")).json;
  assert.equal(j2.status, "degraded");
  assert.equal(j2.incidents[0].service, "vtl");
  const x = await S.call("/health/feed.xml");
  assert.match(x.headers.get("content-type"), /rss/);
  assert.match(x.text, /<title>VTL is down<\/title>/);
  assert.ok(!x.text.includes("mp_"));
  await S.restartVtl();
});

test("OPS-07: browsers get a friendly outage page while API clients keep the JSON 503; the other lab is unaffected", async () => {
  await S.kill("vtl");
  const page = await S.call("/vtl/", { headers: { Accept: "text/html,application/xhtml+xml" } });
  assert.equal(page.status, 503);
  assert.match(page.headers.get("content-type"), /text\/html/);
  assert.match(page.text, /Virtual Technology Lab is temporarily unavailable/);
  assert.equal(page.headers.get("retry-after"), "5");
  assert.match(page.headers.get("content-security-policy"), /default-src 'none'/);
  assert.match(page.text, /http-equiv="refresh"/);
  const api = await S.call("/vtl/api/v1/health", { headers: { Accept: "application/json" } });
  assert.equal(api.status, 503);
  assert.equal(api.json.code, "service_unavailable");
  const fetchApi = await S.call("/api/v1/vtl/workspace", { headers: { Accept: "text/html" } });
  assert.equal(
    fetchApi.json?.code,
    "service_unavailable",
    "API paths are always JSON even with an HTML Accept",
  );
  assert.equal(
    (await S.call("/app", { headers: { Accept: "text/html" } })).status,
    200,
    "VBL still served",
  );
  await S.restartVtl();
});

test("PRT-02: MAU_LOGIN_MODE=portal retires the gateway password login but portal sign-in keeps working", async () => {
  const P = await startStack({
    vblEnv: { PORTAL_SSO_SECRET: SSO, VBL_DEFAULT_INSTITUTION_CODE: "DEMO" },
    env: {
      MAU_LOGIN_MODE: "portal",
      MAU_PORTAL_SSO_SECRET: SSO,
      MAU_PORTAL_LOGIN_URL: "https://portal.example/login",
    },
  });
  try {
    const r = await P.login("student@demo.test");
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "login_retired");
    assert.equal(r.json.portal_login_url, "https://portal.example/login");
    const s = await new PortalSim({
      gatewayUrl: P.base,
      eventSecret: P.sec.por,
      ssoSecret: SSO,
    }).signIn({ studentId: "ONLY-PORTAL" });
    ok(s);
    ok(await P.call("/api/v1/vtl/workspace", { token: s.body.vtl.token }));
    assert.equal((await P.call("/api/v1/vbl/auth/me", { token: s.body.vbl.token })).status, 200);
  } finally {
    await P.stop();
  }
  const G = await startStack();
  try {
    const r = await G.call(`${API}/auth/portal-sso`, {
      method: "POST",
      body: { assertion: "x.y" },
    });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "portal_login_disabled", "default gateway mode: portal route is off");
  } finally {
    await G.stop();
  }
});

test("PRT-05: with MAU_REQUIRE_UNIT_REF=1, portal results must name a unit from the loaded official list", async () => {
  const U = await startStack({ env: { MAU_REQUIRE_UNIT_REF: "1" } });
  try {
    const usim = new PortalSim({ gatewayUrl: U.base, eventSecret: U.sec.por, ssoSecret: "unused" }),
      s = (await U.login("student@demo.test")).json,
      uid = s.unified.unified_id;
    assert.equal(
      (
        await usim.officialGrade({
          unifiedId: uid,
          sourceAssessmentId: "G-1",
          score: 50,
          maxScore: 100,
        })
      ).status,
      422,
      "no unit_ref",
    );
    assert.equal(
      (
        await usim.officialGrade({
          unifiedId: uid,
          sourceAssessmentId: "G-2",
          unitRef: "NOT-LOADED",
          score: 50,
          maxScore: 100,
        })
      ).status,
      422,
      "unit not in list",
    );
    const loaded = await usim.loadUnits([
      { code: "ACC-U05", title: "Bank reconciliation", programme: "ACC", labs: ["vbl"] },
    ]);
    assert.equal(loaded[0].status, 202);
    assert.equal(
      (
        await usim.officialGrade({
          unifiedId: uid,
          sourceAssessmentId: "G-3",
          unitRef: "ACC-U05",
          score: 50,
          maxScore: 100,
        })
      ).status,
      202,
    );
    assert.equal(
      (
        await U.publish(
          "vtl",
          envelope(
            "assessment.result",
            {
              unified_id: uid,
              source_assessment_id: "LAB-1",
              result_kind: "practice",
              official: false,
            },
            { source: "vtl" },
          ),
        )
      ).status,
      202,
      "lab results are exempt",
    );
  } finally {
    await U.stop();
  }
});

test("OPS-01: in production /metrics is off without a token; no VBL/VTL needed for this check", async () => {
  const env = {
    MAU_ENV: "production",
    MAU_PUBLIC_URL: "https://x.mau.test",
    MAU_GATEWAY_PORT: "0",
    MAU_POLL_VTL: "0",
    MAU_INTEGRATION_DB: ":memory:",
    MAU_LOG_QUIET: "1",
    ...Object.fromEntries(
      [
        "MAU_VTL_PORTAL_JWT_SECRET",
        "MAU_VTL_PORTAL_SECRET",
        "MAU_EVENT_SECRET_VBL",
        "MAU_EVENT_SECRET_VTL",
        "MAU_EVENT_SECRET_PORTAL",
        "MAU_VBL_WEBHOOK_SECRET",
      ].map((k) => [k, k.toLowerCase().padEnd(40, "z")]),
    ),
  };
  const g = createGateway({ env }),
    port = await g.start();
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/metrics`)).status, 404);
  } finally {
    await g.stop();
  }
  const g2 = createGateway({ env: { ...env, MAU_METRICS_TOKEN: "t".repeat(32) } }),
    p2 = await g2.start();
  try {
    assert.equal(
      (
        await fetch(`http://127.0.0.1:${p2}/metrics`, {
          headers: { Authorization: `Bearer ${"t".repeat(32)}` },
        })
      ).status,
      200,
    );
  } finally {
    await g2.stop();
  }
});
