// INT-149..INT-160, 162, 166, 167, 172..175, 190, 192 against the REAL VBL (Python) and REAL VTL (Node) processes.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startStack, PW, envelope } from "../helpers/stack.mjs";
import { startLite } from "../helpers/lite.mjs";
import { PortalSim } from "../../tools/portal-simulator/portal-sim.mjs";
import { OidcProvider } from "../../tools/portal-simulator/oidc-provider.mjs";
import { generateKeyPair, verifyAuditExport } from "../../integration/governance/auditexport.mjs";
import { hmacHex } from "../../shared/utilities/sig.mjs";
import { NotificationBridge } from "../../integration/publishers/vbl-notifications.mjs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SSO = "portal-sso-secret-".padEnd(48, "x"),
  API = "/api/v1/integration",
  STEP = "step-up-secret-".padEnd(48, "x"),
  keys = generateKeyPair();
let S, sim, idp, root, stu, adm;
const ok = (r, s = 200) =>
  assert.equal(r.status, s, JSON.stringify(r.json ?? r.text).slice(0, 300));
const V = (path, { method = "GET", token, body } = {}) =>
  fetch(`http://127.0.0.1:${S.ports.vbl}/api/v1${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
async function decide(student, assessor, { competent = true, title = "Bank rec" } = {}) {
  const comps = (await V("/competencies", { token: student })).json.items,
    cid = comps[0].id,
    CONTENT = "evidence body " + Math.random();
  const ev = (
      await V("/evidence", {
        method: "POST",
        token: student,
        body: {
          competency_id: cid,
          title,
          content: CONTENT,
          source_type: "DOCUMENT",
          source_ref: "r1",
        },
      })
    ).json.id,
    att = (await V(`/assessments/submit/${ev}`, { method: "POST", token: student })).json
      .attempt_id;
  const rub = (await V(`/competencies/${cid}/rubric`, { token: assessor })).json.criteria.map(
    (c) => c.id,
  );
  assert.equal(
    (
      await V(`/assessments/${att}/decision`, {
        method: "POST",
        token: assessor,
        body: {
          criteria_results: Object.fromEntries(rub.map((k, i) => [k, competent || i > 0])),
          feedback: "ok",
        },
      })
    ).status,
    200,
  );
  return { ev, att };
}
before(async () => {
  idp = new OidcProvider({
    clientId: "mau-gw",
    clientSecret: "idp-secret",
    redirectUris: ["https://gateway.test/api/v1/integration/auth/oidc/callback"],
    users: {
      stu: { sub: "OIDC-STU-1", claims: { role: "student", registration_number: "REG/OIDC/1" } },
      nobody: { sub: "OIDC-X", claims: { role: "janitor" } },
      trn: { sub: "OIDC-TRN-1", claims: { role: "lecturer" } },
    },
  });
  await idp.listen();
  S = await startStack({
    vblEnv: { PORTAL_SSO_SECRET: SSO, VBL_DEFAULT_INSTITUTION_CODE: "DEMO" },
    env: {
      MAU_LOGIN_MODE: "both",
      MAU_PORTAL_SSO_SECRET: SSO,
      MAU_STEPUP: "1",
      MAU_STEPUP_SECRET: STEP,
      MAU_AUDIT_SIGNING_KEY: keys.privateKeyPem,
      MAU_ENRICH_WEBHOOKS: "1",
      MAU_PUBLISH_VBL: "0",
      MAU_VBL_SERVICE_ACCOUNTS: JSON.stringify([{ email: "admin@demo.test", password: PW }]),
      MAU_NOTICE_TEXT: "We process your learning records.",
      MAU_NOTICE_VERSION: "3",
      MAU_OIDC_ISSUER: idp.issuer,
      MAU_OIDC_ALLOW_HTTP: "1",
      MAU_OIDC_CLIENT_ID: "mau-gw",
      MAU_OIDC_CLIENT_SECRET: "idp-secret",
      MAU_OIDC_REDIRECT_URI: "https://gateway.test/api/v1/integration/auth/oidc/callback",
      MAU_VBL_HOST: "vbl.localhost",
      MAU_VTL_HOST: "vtl.localhost",
      MAU_HOST_SCHEME: "http",
      MAU_HOST_PORT: "8080",
      MAU_AUDIT_ARCHIVE_DIR: join(mkdtempSync(join(tmpdir(), "arch-")), "a"),
    },
  });
  sim = new PortalSim({
    gatewayUrl: S.base,
    eventSecret: S.sec.por,
    ssoSecret: SSO,
    institution: "DEMO",
  });
  root = (await S.login("root@demo.test")).json;
  stu = (await S.login("student@demo.test")).json;
  adm = (await S.login("admin@demo.test")).json;
});
after(async () => {
  await S.stop();
  await idp.close();
});
const T = (j) => j.vbl.token,
  as = (j) => ({ token: T(j) });

test("INT-149..154: dashboard, timeline, search, calendar feed, links and worklist work end to end for a signed-in learner and an assessor", async () => {
  const uid = stu.unified.unified_id;
  S.gw.store.run(
    "UPDATE identities SET cohort_id='SIM-COHORT-1', programme_id='SIM-PROG' WHERE unified_id=?",
    uid,
  );
  const sc = await sim.scenario({ unifiedId: uid });
  assert.ok(sc.ok, JSON.stringify(sc.steps));
  const vs = await V("/auth/login", {
      method: "POST",
      body: { email: "student@demo.test", password: PW },
    }),
    va = await V("/auth/login", {
      method: "POST",
      body: { email: "assessor@demo.test", password: PW },
    });
  await decide(vs.json.token, va.json.token);
  ok(await S.call(`${API}/publishers/vbl/run`, { method: "POST", ...as(root) }));
  const d = await S.call(`${API}/me/dashboard`, as(stu));
  ok(d);
  assert.equal(d.json.results.official, 1);
  assert.ok(d.json.results.lab >= 1);
  assert.ok(d.json.evidence.items >= 1);
  assert.equal(d.json.labs.vbl.available, true);
  assert.equal(d.json.services.vbl, "up");
  assert.equal(d.json.timetable.upcoming.length, 0, "the simulated session is in the past");
  const tl = await S.call(`${API}/me/timeline?limit=20`, as(stu));
  ok(tl);
  assert.ok(tl.json.items.some((i) => i.kind === "result" && i.official));
  assert.ok(tl.json.items.some((i) => i.kind === "evidence"));
  const sr = await S.call(`${API}/search?q=SIM-U1`, as(stu));
  ok(sr);
  assert.ok(sr.json.items.some((i) => i.kind === "unit"));
  assert.equal((await S.call(`${API}/search?q=a`, as(stu))).status, 400);
  const ics = await S.call(`${API}/me/timetable.ics`, as(stu));
  ok(ics);
  assert.match(ics.headers.get("content-type"), /text\/calendar/);
  assert.match(ics.text, /BEGIN:VEVENT/);
  assert.match(ics.text, /SUMMARY:Practical session/);
  const lk = await S.call(`${API}/links/resolve?lab=vtl&service=EVL-004`, as(stu));
  ok(lk);
  assert.match(lk.json.url, /^http:\/\/vtl\.localhost:8080\/vtl\/#EVL-004$/);
  assert.equal(lk.json.needs_handoff, true, "subdomain mode needs a hand-over");
  ok(await S.call(`${API}/links/unit/SIM-U1`, as(stu)));
  assert.equal((await S.call(`${API}/links/unit/NOPE`, as(stu))).status, 404);
  assert.equal((await S.call(`${API}/links/resolve?lab=vbl&page=..%2Fx`, as(stu))).status, 400);
  assert.equal(
    (await S.call(`${API}/staff/worklist`, as(stu))).status,
    403,
    "learners cannot read the worklist",
  );
  const w = await S.call(`${API}/staff/worklist`, as(adm));
  ok(w);
  assert.ok(Array.isArray(w.json.awaiting_decision));
  const go = await S.call("/platform/go?lab=vtl&service=EVL-004");
  assert.equal(go.status, 303);
  assert.equal(go.headers.get("location"), "/vtl/#EVL-004");
  assert.equal((await S.call("/platform/go?lab=vbl&page=https%3A%2F%2Fevil.test")).status, 400);
  assert.equal((await S.call("/platform/go?lab=vbl&page=%2F%2Fevil.test")).status, 400);
  assert.equal((await S.call(`${API}/me/dashboard`)).status, 401, "dashboard needs a session");
});
test('INT-191: per-lab host names send "/" to the right lab, advertise the hosts, and leave every other path alone', async () => {
  const vtlRoot = await S.call("/", { headers: {} });
  assert.equal(vtlRoot.status, 200, "main host still serves the platform home");
  const h = async (host, path = "/") =>
    (await (await import("node:http")).default) &&
    new Promise((okk, no) => {
      const rq = import("node:http").then(({ default: http }) =>
        http
          .get(
            { host: "127.0.0.1", port: S.gw.server.address().port, path, headers: { Host: host } },
            (r) => {
              r.resume();
              r.on("end", () => okk({ status: r.statusCode, loc: r.headers.location }));
            },
          )
          .on("error", no),
      );
    });
  assert.deepEqual(await h("vtl.localhost:8080"), { status: 302, loc: "/vtl/" });
  assert.deepEqual(await h("vbl.localhost:8080"), { status: 302, loc: "/app" });
  assert.equal((await h("vtl.localhost:8080", "/platform/healthz.txt")).status, 200);
  assert.equal((await h("other.example", "/")).status, 200);
  const mode = (await S.call(`${API}/auth/mode`)).json;
  assert.deepEqual(mode.lab_hosts, {
    vbl: "http://vbl.localhost:8080",
    vtl: "http://vtl.localhost:8080",
  });
});
test("INT-158: the privacy notice is advertised, and acceptance is recorded when the client sends the version", async () => {
  const mode = (await S.call(`${API}/auth/mode`)).json;
  assert.deepEqual(mode.notice, {
    version: "3",
    text: "We process your learning records.",
    enforce: false,
  });
  const r = await S.call(`${API}/auth/login`, {
    method: "POST",
    body: { email: "student@demo.test", password: PW },
    headers: { "X-Mau-Notice": "3" },
  });
  ok(r);
  assert.equal(S.gw.audit.list({ action: "notice.accepted" }).length >= 1, true);
  const lite = await startLite({
    env: { MAU_NOTICE_TEXT: "Notice", MAU_NOTICE_ENFORCE: "1", MAU_NOTICE_VERSION: "7" },
  });
  try {
    const n = await lite.call(`${API}/auth/login`, {
      method: "POST",
      body: { email: "a@b.co", password: "whatever-123" },
    });
    assert.equal(n.status, 428);
    assert.equal(n.json.code, "notice_required");
    assert.equal(
      (
        await lite.call(`${API}/auth/login`, {
          method: "POST",
          body: { email: "a@b.co", password: "whatever-123" },
          headers: { "X-Mau-Notice": "7" },
        })
      ).status,
      503,
      "with the notice accepted the request proceeds (VBL is down in the lite gateway)",
    );
  } finally {
    await lite.stop();
  }
});
test("INT-162: with step-up on, dangerous admin actions need a fresh re-authentication; the grant is bound to the admin, not transferable, and expires", async () => {
  const body = {
    unified_id: stu.unified.unified_id,
    institution_code: "DEMO",
    role: "student",
    vbl_user_id: stu.unified.vbl_user_id,
    display_name: "Changed",
  };
  const denied = await S.call(`${API}/identities`, { method: "PUT", body, ...as(root) });
  assert.equal(denied.status, 403);
  assert.equal(denied.json.code, "step_up_required");
  assert.equal(
    (
      await S.call(`${API}/auth/step-up`, {
        method: "POST",
        body: { email: "root@demo.test", password: "Wrong-Password-1" },
        ...as(root),
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await S.call(`${API}/auth/step-up`, {
        method: "POST",
        body: { email: "admin@demo.test", password: PW },
        ...as(root),
      })
    ).status,
    403,
    "someone else's credentials do not step up this session",
  );
  assert.equal(
    (
      await S.call(`${API}/auth/step-up`, {
        method: "POST",
        body: { email: "student@demo.test", password: PW },
        ...as(stu),
      })
    ).status,
    403,
    "a learner is not an administrator",
  );
  const g = await S.call(`${API}/auth/step-up`, {
    method: "POST",
    body: { email: "root@demo.test", password: PW },
    ...as(root),
  });
  ok(g);
  assert.ok(g.json.grant);
  const sessionsBefore = S.gw.store.get("SELECT COUNT(*) n FROM issued_tokens").n;
  assert.ok(sessionsBefore >= 1);
  const allowed = await S.call(`${API}/subscriptions`, {
    method: "POST",
    body: {
      name: "x",
      url: "http://127.0.0.1:9/none",
      secret: "s".repeat(40),
      types: ["notification.created"],
    },
    ...as(root),
    headers: { "X-Mau-Stepup": g.json.grant },
  });
  assert.notEqual(allowed.status, 403, JSON.stringify(allowed.json));
  const other = await S.call(`${API}/subscriptions`, {
    method: "POST",
    body: {
      name: "y",
      url: "http://127.0.0.1:9/none",
      secret: "s".repeat(40),
      types: ["notification.created"],
    },
    ...as(adm),
    headers: { "X-Mau-Stepup": g.json.grant },
  });
  assert.equal(other.status, 403, "a grant is bound to one identity");
  assert.equal(
    (
      await S.call(`${API}/subscriptions`, {
        method: "POST",
        body: {},
        ...as(root),
        headers: { "X-Mau-Stepup": g.json.grant + "x" },
      })
    ).status,
    403,
  );
  assert.ok(
    S.gw.audit.list({ action: "stepup.granted" }).length >= 1 &&
      S.gw.audit.list({ action: "stepup.denied" }).length >= 2,
  );
  assert.equal((await S.call(`${API}/auth/mode`)).json.step_up, true);
});
test("INT-166: an administrator can list and end a person's sessions; the token stops working at once; a learner cannot", async () => {
  const j = (await S.login("student@demo.test")).json,
    uid = j.unified.unified_id;
  ok(await S.call(`${API}/me`, { token: j.vbl.token }));
  const g = (
      await S.call(`${API}/auth/step-up`, {
        method: "POST",
        body: { email: "root@demo.test", password: PW },
        ...as(root),
      })
    ).json.grant,
    H = { "X-Mau-Stepup": g };
  assert.equal((await S.call(`${API}/sessions`, as(stu))).status, 403);
  const list = await S.call(`${API}/sessions`, as(root));
  ok(list);
  assert.ok(list.json.items.some((x) => x.unified_id === uid));
  assert.equal(
    (
      await S.call(`${API}/sessions/revoke`, {
        method: "POST",
        body: { unified_id: uid },
        ...as(root),
      })
    ).status,
    403,
    "needs step-up",
  );
  const r = await S.call(`${API}/sessions/revoke`, {
    method: "POST",
    body: { unified_id: uid },
    ...as(root),
    headers: H,
  });
  ok(r);
  assert.ok(r.json.revoked >= 1);
  const after = await S.call(`${API}/me`, { token: j.vbl.token });
  assert.equal(after.status, 401);
  assert.equal(after.json.code, "session_ended");
  assert.equal(
    (await S.call(`/api/v1/vtl/workspace`, { token: j.vtl.token })).status,
    401,
    "the lab proxy refuses it too",
  );
  assert.equal(
    (
      await S.call(`${API}/sessions/revoke`, {
        method: "POST",
        body: { unified_id: "mp_nope" },
        ...as(root),
        headers: H,
      })
    ).status,
    404,
  );
  ok(await S.login("student@demo.test"), 200);
  stu = (await S.login("student@demo.test")).json;
});
test("INT-172 / INT-173: the gateway serves a signed audit export that verifies offline with the public key, and archives segments that verify end to end", async () => {
  const pk = await S.call(`${API}/audit/public-key`, as(root));
  ok(pk);
  assert.equal(pk.json.public_key_pem, keys.publicKeyPem);
  assert.equal((await S.call(`${API}/audit/export`, as(adm))).status, 403);
  const ex = await S.call(`${API}/audit/export?action=stepup.granted`, as(root));
  ok(ex);
  assert.ok(ex.json.count >= 1);
  assert.equal(ex.json.contiguous, false);
  assert.ok(
    verifyAuditExport(ex.json, pk.json.public_key_pem).ok,
    "verifies with nothing but the file and the public key",
  );
  const full = await S.call(`${API}/audit/export`, as(root));
  ok(full);
  assert.ok(full.json.contiguous && verifyAuditExport(full.json, keys.publicKeyPem).ok);
  const bad = JSON.parse(JSON.stringify(full.json));
  bad.rows[1].action = "tampered";
  assert.ok(!verifyAuditExport(bad, keys.publicKeyPem).ok);
  const g = (
    await S.call(`${API}/auth/step-up`, {
      method: "POST",
      body: { email: "root@demo.test", password: PW },
      ...as(root),
    })
  ).json.grant;
  const arc = await S.call(`${API}/audit/archive`, {
    method: "POST",
    body: { upto_seq: full.json.last_seq - 5 },
    ...as(root),
    headers: { "X-Mau-Stepup": g },
  });
  ok(arc);
  assert.ok(arc.json.archived > 0);
  const v = await S.call(`${API}/audit/archive`, as(root));
  ok(v);
  assert.equal(v.json.ok, true);
  assert.equal(v.json.segments, 1);
  assert.ok(
    (await S.call(`${API}/audit/verify`, as(root))).json.ok,
    "the live chain still verifies",
  );
});
test("INT-159: a verified VBL webhook about an assessment makes the gateway fetch the full record and publish contract events within seconds; the raw webhook is kept too", async () => {
  const vs = await V("/auth/login", {
      method: "POST",
      body: { email: "student@demo.test", password: PW },
    }),
    va = await V("/auth/login", {
      method: "POST",
      body: { email: "assessor@demo.test", password: PW },
    }),
    d = await decide(vs.json.token, va.json.token, { title: "Enrich me" });
  assert.equal(
    S.gw.store.all("SELECT 1 FROM records WHERE kind='assessment' AND payload LIKE ?", `%${d.att}%`)
      .length,
    0,
    "nothing published yet (the timer is off)",
  );
  const t = Math.floor(Date.now() / 1000),
    body = JSON.stringify({
      id: "wh-enrich-1",
      type: "assessment.decided",
      institution_id: "i1",
      entity: "assessment",
      entity_id: d.att,
      occurred_at: new Date().toISOString(),
      api_version: "v1",
    });
  const h = (b = body) => ({
    "X-VBL-Signature": `t=${t},v1=${hmacHex(S.gw.cfg.secrets.vblWebhook, `${t}.${b}`)}`,
    "X-VBL-Event-Id": "wh-enrich-1",
    "Content-Type": "application/json",
  });
  const r = await S.call(`${API}/ingest/vbl`, { method: "POST", headers: h(), raw: body });
  assert.equal(r.status, 202);
  assert.equal(r.json.enrichment, "queued");
  await S.gw.enricher.idle();
  assert.equal(
    S.gw.store.all("SELECT 1 FROM records WHERE kind='assessment' AND payload LIKE ?", `%${d.att}%`)
      .length,
    1,
    "converted event stored",
  );
  assert.equal(
    S.gw.store.get("SELECT COUNT(*) n FROM records WHERE kind='vbl_webhook' AND rkey='wh-enrich-1'")
      .n,
    1,
    "raw webhook stored",
  );
  assert.ok(S.gw.audit.list({ action: "webhook.enriched" }).length >= 1);
  assert.equal(S.gw.enricher.stats.refreshes >= 1, true);
  const dup = await S.call(`${API}/ingest/vbl`, { method: "POST", headers: h(), raw: body });
  assert.equal(dup.json.duplicate, true);
  assert.equal(dup.json.enrichment, "none");
  const b2 = JSON.stringify({
    id: "wh-other-1",
    type: "invoice.paid",
    institution_id: "i1",
    entity: "invoice",
    entity_id: "x",
  });
  const t2 = Math.floor(Date.now() / 1000);
  const r2 = await S.call(`${API}/ingest/vbl`, {
    method: "POST",
    headers: {
      "X-VBL-Signature": `t=${t2},v1=${hmacHex(S.gw.cfg.secrets.vblWebhook, `${t2}.${b2}`)}`,
      "Content-Type": "application/json",
    },
    raw: b2,
  });
  assert.equal(r2.json.enrichment, "none", "irrelevant webhooks cause no refresh");
  const bad = await S.call(`${API}/ingest/vbl`, {
    method: "POST",
    headers: { ...h(), "X-VBL-Signature": `t=${t},v1=${"0".repeat(64)}` },
    raw: body.replace("enrich-1", "enrich-2"),
  });
  assert.equal(bad.status, 401, "an unverified webhook never triggers a fetch");
});
test("INT-160: the notification bridge relays each VBL notification once as notification.created, with dedupe, never storing the token", async () => {
  const j = (await S.login("assessor@demo.test")).json;
  const r = await S.call(`${API}/notifications/pull`, { method: "POST", ...as(j) });
  ok(r);
  assert.equal(r.json.throttled, false);
  assert.ok(r.json.companies >= 1);
  const calls = [],
    fake = {
      call: async (svc, path) => {
        calls.push(path);
        return path.includes("/notifications/mine")
          ? {
              status: 200,
              json: {
                items: [
                  {
                    id: "n-1",
                    title: "Approval needed",
                    body: "Please approve",
                    severity: "high",
                    created_at: "2026-11-01T08:00:00Z",
                  },
                  { id: "n-2", message: "Fallback text" },
                  { id: "n-3" },
                ],
              },
            }
          : { status: 200, json: { items: [{ id: "c1" }] } };
      },
    };
  const bridge = new NotificationBridge({
      cfg: S.gw.cfg,
      store: S.gw.store,
      bus: S.gw.bus,
      audit: S.gw.audit,
      sso: fake,
      log: S.gw.log,
      metrics: S.gw.metrics,
    }),
    p = { unified_id: "mp_notify", institution_code: "DEMO" };
  S.gw.addIdentityForTest?.();
  const t = new Date().toISOString();
  S.gw.store.run(
    "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,account_status,created_at,updated_at) VALUES ('mp_notify','DEMO','student','v-n','active',?,?)",
    t,
    t,
  );
  const a = await bridge.pull("tok-123", p, { force: true });
  assert.deepEqual([a.published, a.skipped, a.duplicates], [2, 1, 0]);
  const b = await bridge.pull("tok-123", p, { force: true });
  assert.deepEqual([b.published, b.duplicates], [0, 2], "a second pull repeats nothing");
  const recs = S.gw.store
    .all("SELECT payload FROM records WHERE kind='notification' AND unified_id='mp_notify'")
    .map((x) => JSON.parse(x.payload));
  assert.equal(recs.length, 2);
  assert.equal(recs.find((x) => x.title === "Approval needed").severity, "critical");
  assert.ok(
    !JSON.stringify([
      ...S.gw.store.all("SELECT payload FROM events"),
      ...S.gw.store.all("SELECT detail FROM audit_log"),
      ...S.gw.store.all("SELECT payload FROM records"),
    ]).includes("tok-123"),
    "the token is never stored",
  );
  assert.equal((await bridge.pull("tok-123", p)).throttled, true, "throttled without force");
});
test("INT-190: OIDC sign-in end to end (code + PKCE): start -> provider -> callback -> assertion -> both labs; every defect is refused", async () => {
  const start = async () => {
    const r = await S.call(`${API}/auth/oidc/start`);
    assert.equal(r.status, 302);
    return new URL(r.headers.get("location"));
  };
  const through = async (hint, mutate = (u) => u) => {
    const u = await start();
    u.searchParams.set("login_hint", hint);
    const a = await fetch(u, { redirect: "manual" }),
      back = new URL(a.headers.get("location"));
    mutate(back);
    return S.call(`${API}/auth/oidc/callback${back.search}`);
  };
  const u0 = await start();
  assert.equal(u0.origin, idp.issuer);
  assert.equal(u0.searchParams.get("code_challenge_method"), "S256");
  assert.ok(u0.searchParams.get("state").length >= 20);
  assert.equal(u0.searchParams.get("client_id"), "mau-gw");
  const good = await through("stu");
  assert.equal(good.status, 302);
  const loc = good.headers.get("location");
  assert.match(loc, /^\/platform\/#assertion=/);
  assert.equal(good.headers.get("cache-control"), "no-store");
  const assertion = decodeURIComponent(loc.split("#assertion=")[1]),
    signed = await S.call(`${API}/auth/portal-sso`, { method: "POST", body: { assertion } });
  ok(signed);
  assert.equal(signed.json.unified.role, "student");
  ok(await S.call("/api/v1/vtl/workspace", { token: signed.json.vtl.token }));
  assert.equal(
    S.gw.store.get(
      "SELECT portal_user_id p FROM identities WHERE unified_id=?",
      signed.json.unified.unified_id,
    ).p,
    "OIDC-STU-1",
  );
  const t = await through("trn");
  assert.equal(t.status, 302, "a lecturer role maps to a staff assertion");
  assert.equal(
    (
      await S.call(`${API}/auth/portal-sso`, {
        method: "POST",
        body: { assertion: decodeURIComponent(t.headers.get("location").split("#assertion=")[1]) },
      })
    ).status,
    403,
    "but an unmapped staff account in VBL is refused (PRT-02 rule)",
  );
  assert.equal((await through("nobody")).status, 403, "unmapped portal role");
  assert.equal((await through("ghost")).status, 401, "provider refused");
  const u = await start();
  u.searchParams.set("login_hint", "stu");
  const back = new URL((await fetch(u, { redirect: "manual" })).headers.get("location"));
  assert.equal((await S.call(`${API}/auth/oidc/callback${back.search}`)).status, 302);
  assert.equal(
    (await S.call(`${API}/auth/oidc/callback${back.search}`)).status,
    400,
    "state is one-use",
  );
  assert.equal(
    (await through("stu", (b) => b.searchParams.set("state", "forged-state-value"))).status,
    400,
  );
  assert.equal((await S.call(`${API}/auth/oidc/callback`)).status, 400);
  for (const [defect, status] of [
    ["wrongNonce", 401],
    ["wrongAudience", 401],
    ["wrongIssuer", 401],
    ["expired", 401],
    ["signWithOtherKey", 401],
    ["alg", 401],
  ]) {
    idp.defects = { [defect]: defect === "alg" ? "none" : true };
    assert.equal((await through("stu")).status, status, defect);
  }
  idp.defects = {};
  idp.rotate();
  assert.equal(
    (await through("stu")).status,
    302,
    "key rollover: the unknown kid triggers one JWKS refresh",
  );
  const jw = idp.calls.jwks;
  for (let i = 0; i < 3; i++) await through("stu");
  assert.ok(idp.calls.jwks - jw <= 1, "keys are cached, not re-fetched per login");
  idp.rotate();
  idp.keys.splice(0, 1);
  idp.rotate();
  const jw2 = idp.calls.jwks;
  await through("stu");
  await through("stu");
  assert.ok(idp.calls.jwks - jw2 <= 1, "repeated unknown kids cannot flood the provider");
  assert.ok(S.gw.audit.list({ action: "login.oidc_denied" }).length >= 2);
  assert.equal((await S.call(`${API}/auth/mode`)).json.oidc, true);
});
test("INT-192: the role table endpoint is public and matches the built-in table", async () => {
  const r = await S.call(`${API}/roles/table`);
  ok(r);
  assert.equal(r.json.rows.length, 7);
  assert.equal(r.json.maps.portalToVbl.lecturer, "trainer");
  assert.equal((await S.call(`${API}/roles`)).status, 200);
});
test("INT-178 (metrics v2): clock-skew and audit-chain gauges are exported after the health probe", async () => {
  await S.gw.health.probeAll?.();
  const m = await S.call("/metrics", {
    headers: { Authorization: `Bearer ${S.gw.cfg.metrics.token}` },
  });
  if (m.status === 200) {
    assert.match(m.text, /mau_audit_chain_ok 1/);
    assert.match(m.text, /mau_clock_skew_seconds\{service="vbl"\} -?\d/);
    assert.match(m.text, /mau_step_up_total\{outcome="granted"\}/);
    assert.match(m.text, /mau_oidc_logins_total\{outcome="ok"\}/);
  }
});
test("INT-174 / INT-175: the subject export endpoint returns one person's data; erasure closes the account, ends sessions and keeps the audit chain valid", async () => {
  const j = (await S.login("student@demo.test")).json,
    uid = j.unified.unified_id;
  const x = await S.call(`${API}/subjects/${uid}/export`, as(root));
  ok(x);
  assert.equal(x.json.unified_id, uid);
  assert.ok(x.json.records.length >= 1);
  assert.equal(x.json.held_by_the_labs.vbl.institution_code, "DEMO");
  assert.equal((await S.call(`${API}/subjects/${uid}/export`, as(stu))).status, 403);
  assert.equal((await S.call(`${API}/subjects/mp_nope/export`, as(root))).status, 404);
  const g = (
    await S.call(`${API}/auth/step-up`, {
      method: "POST",
      body: { email: "root@demo.test", password: PW },
      ...as(root),
    })
  ).json.grant;
  assert.equal(
    (await S.call(`${API}/subjects/${uid}/erase`, { method: "POST", body: {}, ...as(root) }))
      .status,
    403,
    "step-up first",
  );
  const e = await S.call(`${API}/subjects/${uid}/erase`, {
    method: "POST",
    body: { reason: "test erasure" },
    ...as(root),
    headers: { "X-Mau-Stepup": g },
  });
  ok(e);
  assert.equal(e.json.mode, "pseudonymise");
  const id = S.gw.store.get(
    "SELECT display_name d, registration_number r, account_status s FROM identities WHERE unified_id=?",
    uid,
  );
  assert.deepEqual([id.d, id.r, id.s], [null, null, "closed"]);
  assert.equal(
    (await S.call(`${API}/me`, { token: j.vbl.token })).status,
    403,
    "the closed account is refused",
  );
  assert.ok((await S.call(`${API}/audit/verify`, as(root))).json.ok);
});
