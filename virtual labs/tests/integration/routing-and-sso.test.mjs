import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startStack } from "../helpers/stack.mjs";
import { signJwt } from "../../shared/utilities/jwt.mjs";
let S;
const sessions = {};
before(async () => {
  S = await startStack();
  for (const u of ["student", "trainer", "assessor", "admin", "root"])
    sessions[u] = (await S.login(`${u}@demo.test`)).json;
});
after(async () => {
  await S.stop();
});

test("VBL, VTL and the gateway all start and report healthy", async () => {
  const r = await S.call("/health/services");
  assert.equal(r.json.status, "up");
  assert.equal(r.json.services.vbl.state, "up");
  assert.equal(r.json.services.vtl.state, "up");
  assert.equal((await S.call("/health/live")).status, 200);
  assert.equal((await S.call("/health/ready")).status, 200);
  assert.equal((await S.call("/health/vbl")).status, 200);
  assert.equal((await S.call("/health/vtl")).status, 200);
  assert.equal((await S.call("/health/integration")).json.audit_chain.ok, true);
});
test("routing: platform home, VBL original paths, VBL alias, VTL under /vtl, API aliases", async () => {
  assert.match((await S.call("/")).text, /Sign in once/);
  const app = await S.call("/app");
  assert.equal(app.status, 200);
  assert.match(app.text, /platform\/shell\.js/, "shell injected into VBL");
  assert.equal((await S.call("/vbl")).status, 308);
  assert.equal((await S.call("/vbl")).headers.get("location"), "/app");
  assert.equal((await S.call("/vtl")).status, 308);
  const vtl = await S.call("/vtl/");
  assert.equal(vtl.status, 200);
  assert.match(vtl.text, /Virtual Technology Lab/);
  assert.match(vtl.text, /platform\/shell\.js/, "shell injected into VTL");
  assert.equal((await S.call("/api/v1/vbl/health")).status, 200);
  assert.equal((await S.call("/api/v1/health")).status, 200);
  assert.equal((await S.call("/api/v1/vtl/health")).status, 200);
  assert.equal((await S.call("/vtl/api/v1/health")).status, 200);
  assert.equal((await S.call("/api/v1/integration/")).json.contract_version, "v1");
});
test("original frontend assets of both subsystems load through the gateway (no broken static assets)", async () => {
  for (const p of ["/app/app.js", "/app/api.js", "/app/session.js"]) {
    const r = await S.call(p);
    assert.equal(r.status, 200, p);
    assert.match(r.headers.get("content-type"), /javascript/);
  }
  for (const p of [
    "/vtl/js/app.js",
    "/vtl/css/base.css",
    "/vtl/css/vtl.css",
    "/vtl/catalogue.json",
  ])
    assert.equal((await S.call(p)).status, 200, p); // the Technology Lab's own interface (integration/vtl-ui)
  for (const p of ["/vtl/register.html", "/vtl/autopilot.html", "/vtl/app.js", "/vtl/common.js"])
    assert.equal(
      (await S.call(p)).status,
      404,
      `${p}: the old developer pages are no longer served`,
    );
  assert.equal((await S.call("/platform/shell.js")).status, 200);
  assert.equal((await S.call("/platform/../../package.json")).status, 404);
});
test("VBL keeps its own sign-in untouched: direct /api/v1/auth/login still works through the gateway", async () => {
  const r = await S.call("/api/v1/auth/login", {
    method: "POST",
    body: { email: "student@demo.test", password: "Str0ngPassw0rd" },
  });
  assert.equal(r.status, 200);
  assert.ok(r.json.token);
  assert.equal(
    (
      await S.call("/api/v1/auth/login", {
        method: "POST",
        body: { email: "student@demo.test", password: "nope-nope-nope" },
      })
    ).status,
    401,
  );
});
test("unified login: one sign-in yields a VBL token and a VTL token that VTL itself accepts", async () => {
  const s = sessions.student;
  assert.equal(s.unified.role, "student");
  assert.match(s.unified.unified_id, /^mp_[a-f0-9]{32}$/);
  assert.equal(s.vtl.access, true);
  assert.equal(s.vtl.role, "student");
  assert.equal((await S.call("/api/v1/vtl/workspace", { token: s.vtl.token })).status, 200);
  assert.equal((await S.call("/api/v1/vbl/auth/me", { token: s.vbl.token })).json.role, "student");
});
test("role mapping contract: no escalation by role equivalence; only platform_admin gets VTL admin", async () => {
  assert.equal(sessions.trainer.vtl.role, "trainer");
  assert.equal(sessions.assessor.vtl.role, "trainer");
  assert.equal(sessions.admin.vtl.role, "trainer");
  assert.equal(sessions.root.vtl.role, "admin");
  const direct = (p) => `http://127.0.0.1:${S.ports.vtl}/vtl/api/v1${p}`; // role mapping is the lab's own rule, so ask the lab itself
  assert.equal(
    (await S.call(direct("/system/status"), { token: sessions.admin.vtl.token })).status,
    200,
    "trainer-level",
  );
  const sys = await S.call(direct("/system/status"), { token: sessions.student.vtl.token });
  assert.equal(sys.status, 403);
  for (const who of ["student", "admin", "root"])
    assert.equal(
      (await S.call("/vtl/api/v1/system/status", { token: sessions[who].vtl.token })).status,
      403,
      `${who}: system status is not reachable from a browser at all`,
    );
  const roles = (await S.call("/api/v1/integration/roles")).json;
  assert.equal(roles.default, "deny");
  assert.equal(roles.vbl_to_vtl.institution_admin, "trainer");
  assert.equal(roles.vbl_to_vtl.qa, null);
});
test("default-deny: VBL roles without a VTL mapping sign in to VBL but receive no VTL token", async () => {
  const mk = async (role) =>
    (
      await S.call("/api/v1/users", {
        method: "POST",
        token: sessions.admin.vbl.token,
        body: { email: `${role}@demo.test`, name: role, password: "Str0ngPassw0rd", role },
      })
    ).status;
  assert.equal(await mk("qa"), 201);
  assert.equal(await mk("employer_supervisor"), 201);
  for (const r of ["qa", "employer_supervisor"]) {
    const l = (await S.login(`${r}@demo.test`)).json;
    assert.equal(l.vbl.token.length > 10, true);
    assert.equal(l.vtl.access, false);
    assert.equal(l.vtl.reason, "role_not_mapped");
    assert.equal(l.vtl.token, undefined);
  }
});
test("identity mapping: stable immutable ids, never keyed by name or email", async () => {
  const again = (await S.login("student@demo.test")).json;
  assert.equal(
    again.unified.unified_id,
    sessions.student.unified.unified_id,
    "same person keeps the same id",
  );
  assert.notEqual(sessions.student.unified.unified_id, sessions.trainer.unified.unified_id);
  assert.throws(
    () =>
      S.gw.store.run(
        "UPDATE identities SET unified_id=? WHERE unified_id=?",
        "mp_x",
        sessions.student.unified.unified_id,
      ),
    /immutable/,
  );
  assert.throws(
    () =>
      S.gw.store.run(
        "UPDATE identities SET vbl_user_id=? WHERE unified_id=?",
        "x",
        sessions.student.unified.unified_id,
      ),
    /immutable/,
  );
  assert.throws(
    () =>
      S.gw.store.run(
        "DELETE FROM identities WHERE unified_id=?",
        sessions.student.unified.unified_id,
      ),
    /never deleted/,
  );
});
test("identity provisioning: admin attaches registration/cohort/programme; student cannot", async () => {
  const users = (await S.call("/api/v1/users?limit=500", { token: sessions.admin.vbl.token })).json
      .items,
    st = users.find((u) => u.email === "student@demo.test");
  const body = {
    vbl_user_id: st.id,
    registration_number: "B13/00001/26",
    cohort_id: "C2026A",
    programme_id: "DBM",
    portal_user_id: "portal-stu-1",
  };
  assert.equal(
    (
      await S.call("/api/v1/integration/identities", {
        method: "PUT",
        token: sessions.student.vbl.token,
        body,
      })
    ).status,
    403,
  );
  const ok = await S.call("/api/v1/integration/identities", {
    method: "PUT",
    token: sessions.admin.vbl.token,
    body,
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.registration_number, "B13/00001/26");
  assert.equal(ok.json.unified_id, sessions.student.unified.unified_id);
  const dup = await S.call("/api/v1/integration/identities", {
    method: "PUT",
    token: sessions.admin.vbl.token,
    body: {
      vbl_user_id: users.find((u) => u.email === "trainer@demo.test").id,
      registration_number: "B13/00001/26",
    },
  });
  assert.equal(dup.status, 409, "registration numbers are unique per institution");
  assert.equal(
    (
      await S.call("/api/v1/integration/identities", {
        method: "PUT",
        token: sessions.admin.vbl.token,
        body: { vbl_user_id: "does-not-exist" },
      })
    ).status,
    404,
  );
  assert.equal(
    (await S.call("/api/v1/integration/me", { token: sessions.student.vbl.token })).json.identity
      .cohort_id,
    "C2026A",
  );
});
test("VTL admin override requires a platform administrator and is audited", async () => {
  const users = (await S.call("/api/v1/users?limit=500", { token: sessions.admin.vbl.token })).json
      .items,
    tr = users.find((u) => u.email === "trainer@demo.test");
  assert.equal(
    (
      await S.call("/api/v1/integration/identities", {
        method: "PUT",
        token: sessions.admin.vbl.token,
        body: { vbl_user_id: tr.id, vtl_role_override: "admin" },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await S.call("/api/v1/integration/identities", {
        method: "PUT",
        token: sessions.trainer.vbl.token,
        body: { vbl_user_id: tr.id },
      })
    ).status,
    403,
  );
  assert.equal(S.gw.audit.verify().ok, true);
});
test("VTL verifies SSO assertions with its own code: bad issuer/audience/signature/expiry/alg are all refused", async () => {
  const now = Math.floor(Date.now() / 1000),
    base = {
      iss: "mau-gateway",
      aud: "virtual-technology-lab",
      sub: "x1",
      name: "X",
      role: "student",
      iat: now,
      exp: now + 600,
    };
  const ex = (jwt) =>
    S.call(`http://127.0.0.1:${S.ports.vtl}/vtl/api/v1/portal/sso/exchange`, {
      method: "POST",
      body: { jwt },
    }); // the lab verifies assertions itself; the browser door never carries this
  assert.equal(
    (await S.call("/vtl/api/v1/portal/sso/exchange", { method: "POST", body: { jwt: "x" } }))
      .status,
    403,
    "not available through the browser-facing gateway",
  );
  assert.equal((await ex(signJwt(base, S.gw.cfg.secrets.vtlPortalJwt))).status, 200);
  assert.equal(
    (await ex(signJwt({ ...base, iss: "evil" }, S.gw.cfg.secrets.vtlPortalJwt))).status,
    401,
  );
  assert.equal(
    (await ex(signJwt({ ...base, aud: "other-app" }, S.gw.cfg.secrets.vtlPortalJwt))).status,
    401,
  );
  assert.equal((await ex(signJwt(base, "wrong-secret-wrong-secret-wrong-secret"))).status, 401);
  assert.equal(
    (await ex(signJwt({ ...base, exp: now - 3600 }, S.gw.cfg.secrets.vtlPortalJwt))).status,
    401,
  );
  assert.equal(
    (await ex(signJwt({ ...base, role: "superuser" }, S.gw.cfg.secrets.vtlPortalJwt))).status >=
      400,
    true,
    "unknown role is default-denied",
  );
  const none = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${Buffer.from(JSON.stringify(base)).toString("base64url")}.`;
  assert.equal((await ex(none)).status, 401);
});
test("logout coordination: ends the VBL session and revokes the VTL token at the gateway", async () => {
  const l = (await S.login("trainer@demo.test")).json;
  assert.equal((await S.call("/api/v1/vtl/workspace", { token: l.vtl.token })).status, 200);
  const out = await S.call("/api/v1/integration/auth/logout", {
    method: "POST",
    token: l.vbl.token,
    headers: { "X-VTL-Token": l.vtl.token },
  });
  assert.equal(out.json.vbl, "revoked");
  assert.equal(out.json.vtl, "revoked");
  assert.equal(
    (await S.call("/api/v1/vtl/workspace", { token: l.vtl.token })).status,
    401,
    "VTL token no longer usable via the platform",
  );
  assert.equal(
    (await S.call("/api/v1/vbl/auth/me", { token: l.vbl.token })).status,
    401,
    "VBL session ended",
  );
  assert.equal((await S.call("/api/v1/integration/me", { token: l.vbl.token })).status, 401);
});
test("environments are data-driven: unit references decide which labs apply; none registered -> role-based", async () => {
  const t = sessions.student.vbl.token;
  let r = (await S.call("/api/v1/integration/practice/environments", { token: t })).json;
  assert.match(r.basis, /no unit references/);
  assert.equal(r.labs.vbl.available, true);
  assert.equal(r.labs.vtl.available, true);
  const ev = await S.publish("portal", {
    event_id: "unit-it-1",
    type: "unit.reference",
    version: "v1",
    source: "portal",
    occurred_at: new Date().toISOString(),
    institution_code: "DEMO",
    data: { code: "ICT101", title: "Networking basics", programme_code: "DBM", labs: ["vtl"] },
  });
  assert.equal(ev.status, 202);
  r = (await S.call("/api/v1/integration/practice/environments", { token: t })).json;
  assert.match(r.basis, /registered unit references/);
  assert.equal(r.labs.vtl.available, true);
  assert.equal(r.labs.vbl.available, false, "programme DBM only has a VTL unit registered");
});

test("VTL real-time collaboration websocket works THROUGH the gateway, and a revoked session cannot open one", async () => {
  const l = (await S.login("student@demo.test")).json,
    url = (tok) =>
      `ws://127.0.0.1:${S.ports.gw}/vtl/ws/collab?doc=docint1&create=1&token=${encodeURIComponent(tok)}`;
  const hello = await new Promise((ok, no) => {
    const ws = new WebSocket(url(l.vtl.token));
    const t = setTimeout(() => no(new Error("no hello within 5s")), 5000);
    ws.onmessage = (e) => {
      clearTimeout(t);
      ws.close();
      ok(JSON.parse(e.data));
    };
    ws.onerror = () => {
      clearTimeout(t);
      no(new Error("websocket error"));
    };
  });
  assert.equal(hello.type, "hello");
  assert.equal(hello.doc, "docint1");
  await S.call("/api/v1/integration/auth/logout", {
    method: "POST",
    token: l.vbl.token,
    headers: { "X-VTL-Token": l.vtl.token },
  });
  const refused = await new Promise((ok) => {
    const ws = new WebSocket(url(l.vtl.token));
    ws.onopen = () => {
      ws.close();
      ok("opened");
    };
    ws.onerror = () => ok("refused");
    ws.onclose = () => ok("refused");
  });
  assert.equal(refused, "refused");
});
