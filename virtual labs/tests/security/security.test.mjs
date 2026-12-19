import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startStack, envelope as env } from "../helpers/stack.mjs";
import { signJwt } from "../../shared/utilities/jwt.mjs";
let S,
  ses = {},
  id = {};
before(async () => {
  S = await startStack({ env: { MAU_LOGIN_RATE: "6", MAU_API_RATE: "40" } });
  for (const u of ["student", "trainer", "admin", "root"]) {
    ses[u] = (await S.login(`${u}@demo.test`)).json;
    id[u] = ses[u].unified.unified_id;
  }
});
after(async () => {
  await S.stop();
});

test("unauthorized access: no token, malformed token, forged VBL token and forged VTL token are all refused", async () => {
  for (const p of [
    "/api/v1/integration/me",
    "/api/v1/integration/data/assessment",
    "/api/v1/integration/identities",
    "/api/v1/integration/events",
  ])
    assert.equal((await S.call(p)).status, 401, p);
  assert.equal((await S.call("/api/v1/integration/me", { token: "abc" })).status, 401);
  assert.equal(
    (await S.call("/api/v1/integration/me", { token: ses.student.vbl.token.slice(0, -4) + "AAAA" }))
      .status,
    401,
  );
  assert.equal((await S.call("/api/v1/vtl/workspace", { token: "abc.def.ghi" })).status, 401);
  const forged = signJwt(
    {
      iss: "mau-gateway",
      aud: "virtual-technology-lab",
      sub: "attacker",
      name: "A",
      role: "admin",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 600,
    },
    "attacker-secret-attacker-secret-1234",
  );
  assert.equal(
    (await S.call("/api/v1/vtl/system/status", { token: forged })).status,
    401,
    "token signed with the wrong secret cannot become VTL admin",
  );
  assert.equal(
    (await S.call("/vtl/api/v1/system/status", { token: forged })).status,
    403,
    "and the browser door does not carry system status at all",
  );
});
test("expired token rejection (VTL side and gateway side)", async () => {
  const now = Math.floor(Date.now() / 1000),
    exp = signJwt(
      {
        iss: "mau-gateway",
        aud: "virtual-technology-lab",
        sub: "x",
        name: "X",
        role: "student",
        iat: now - 7200,
        exp: now - 3600,
      },
      S.gw.cfg.secrets.vtlPortalJwt,
    );
  assert.equal(
    (
      await S.call(`http://127.0.0.1:${S.ports.vtl}/vtl/api/v1/portal/sso/exchange`, {
        method: "POST",
        body: { jwt: exp },
      })
    ).status,
    401,
  ); // the lab itself rejects an expired assertion
  assert.equal(
    (await S.call("/vtl/api/v1/portal/sso/exchange", { method: "POST", body: { jwt: exp } }))
      .status,
    403,
    "and the browser-facing gateway never carries sign-in exchanges",
  );
  assert.equal(
    (await S.call("/vtl/api/v1/workspace", { token: exp })).status,
    401,
    "an assertion is not itself a session token",
  );
  const { verifyJwt } = await import("../../shared/utilities/jwt.mjs");
  assert.throws(() => verifyJwt(exp, S.gw.cfg.secrets.vtlPortalJwt), /expired/);
  assert.throws(
    () => verifyJwt(`${Buffer.from('{"alg":"none"}').toString("base64url")}.e30.`, "x"),
    /refused/,
  );
});
test("cross-student data access is blocked: a student only ever reads their own records", async () => {
  const other = await S.call("/api/v1/users", {
    method: "POST",
    token: ses.admin.vbl.token,
    body: { email: "other@demo.test", name: "Other", password: "Str0ngPassw0rd", role: "student" },
  });
  assert.equal(other.status, 201);
  const o = (await S.login("other@demo.test")).json;
  id.other = o.unified.unified_id;
  await S.publish(
    "vbl",
    env("assessment.result", {
      unified_id: id.student,
      source_assessment_id: "X-1",
      unit_ref: "U1",
      result_kind: "practice",
      official: false,
      score: 10,
    }),
  );
  await S.publish(
    "vbl",
    env("assessment.result", {
      unified_id: id.other,
      source_assessment_id: "X-2",
      unit_ref: "U1",
      result_kind: "practice",
      official: false,
      score: 20,
    }),
  );
  const mine = (
    await S.call("/api/v1/integration/data/assessment", { token: ses.student.vbl.token })
  ).json.items;
  assert.ok(mine.length && mine.every((r) => r.unified_id === id.student));
  const peek = await S.call(`/api/v1/integration/data/assessment?unified_id=${id.other}`, {
    token: ses.student.vbl.token,
  });
  assert.equal(peek.status, 403);
  const theirs = (await S.call("/api/v1/integration/data/assessment", { token: o.vbl.token })).json
    .items;
  assert.ok(theirs.every((r) => r.unified_id === id.other));
  const staff = (
    await S.call(`/api/v1/integration/data/assessment?unified_id=${id.other}`, {
      token: ses.trainer.vbl.token,
    })
  ).json.items;
  assert.ok(staff.length >= 1, "trainers may read their institution's learners");
  assert.equal(
    (await S.call("/api/v1/integration/identities", { token: ses.student.vbl.token })).status,
    403,
  );
  assert.equal(
    (await S.call("/api/v1/integration/dead-letters", { token: ses.student.vbl.token })).status,
    403,
  );
  assert.equal(
    (await S.call("/api/v1/integration/data/nonsense", { token: ses.student.vbl.token })).status,
    404,
  );
});
test("cross-institution access is blocked for events, identities and reads", async () => {
  const t = new Date().toISOString();
  S.gw.store.run(
    "INSERT INTO identities(unified_id,institution_code,role,vbl_user_id,vtl_user_id,created_at,updated_at) VALUES ('mp_otherinst','OTHER','student','vbl-x','mp_otherinst',?,?)",
    t,
    t,
  );
  const cross = await S.publish(
    "vbl",
    env(
      "assessment.result",
      {
        unified_id: "mp_otherinst",
        source_assessment_id: "Z-1",
        unit_ref: "U1",
        result_kind: "practice",
        official: false,
      },
      { inst: "DEMO" },
    ),
  );
  assert.equal(cross.status, 403);
  assert.match(cross.json.error, /cross-institution/);
  assert.equal(
    (
      await S.publish(
        "vbl",
        env(
          "assessment.result",
          {
            unified_id: id.student,
            source_assessment_id: "Z-2",
            unit_ref: "U1",
            result_kind: "practice",
            official: false,
          },
          { inst: "OTHER" },
        ),
      )
    ).status,
    403,
    "identity belongs to DEMO, event claims OTHER",
  );
  assert.equal(
    (
      await S.publish(
        "vbl",
        env(
          "assessment.result",
          {
            unified_id: "mp_otherinst",
            source_assessment_id: "Z-3",
            unit_ref: "U1",
            result_kind: "practice",
            official: false,
          },
          { inst: "OTHER" },
        ),
      )
    ).status,
    202,
  );
  const adm = (await S.call("/api/v1/integration/identities", { token: ses.admin.vbl.token })).json
    .items;
  assert.ok(
    adm.every((i) => i.institution_code === "DEMO") &&
      !adm.some((i) => i.unified_id === "mp_otherinst"),
  );
  assert.ok(
    (await S.call("/api/v1/integration/events", { token: ses.admin.vbl.token })).json.items.every(
      (e) => e.institution_code === "DEMO",
    ),
  );
  assert.equal(
    (
      await S.call("/api/v1/integration/data/assessment", { token: ses.trainer.vbl.token })
    ).json.items.some((r) => r.unified_id === "mp_otherinst"),
    false,
  );
  assert.ok(
    (await S.call("/api/v1/integration/events", { token: ses.root.vbl.token })).json.items.some(
      (e) => e.institution_code === "OTHER",
    ),
    "platform admin sees all",
  );
});
test("role escalation attempts fail: no VTL admin from institution_admin, no self-service overrides, closed accounts are locked out", async () => {
  const mine = (await S.call("/api/v1/integration/me", { token: ses.student.vbl.token })).json;
  assert.equal(mine.role, "student");
  assert.equal(
    (
      await S.call("/api/v1/integration/identities", {
        method: "PUT",
        token: ses.student.vbl.token,
        body: { vbl_user_id: "x", vtl_role_override: "admin" },
      })
    ).status,
    403,
  );
  assert.equal(ses.admin.vtl.role, "trainer");
  const users = (await S.call("/api/v1/users?limit=500", { token: ses.admin.vbl.token })).json
      .items,
    oth = users.find((u) => u.email === "other@demo.test");
  assert.equal(
    (
      await S.call("/api/v1/integration/identities", {
        method: "PUT",
        token: ses.admin.vbl.token,
        body: { vbl_user_id: oth.id, account_status: "suspended" },
      })
    ).status,
    200,
  );
  assert.equal(
    (await S.login("other@demo.test")).status,
    403,
    "suspended identity cannot start a unified session",
  );
  assert.equal(
    (
      await S.call("/api/v1/integration/me", {
        token: (
          await S.call("/api/v1/auth/login", {
            method: "POST",
            body: { email: "other@demo.test", password: "Str0ngPassw0rd" },
          })
        ).json.token,
      })
    ).status,
    403,
    "and cannot use the integration API with a direct VBL token either (takes effect immediately)",
  );
  assert.equal(
    (
      await S.publish(
        "vbl",
        env("assessment.result", {
          unified_id: id.other,
          source_assessment_id: "Z-9",
          unit_ref: "U",
          result_kind: "practice",
          official: false,
        }),
      )
    ).status,
    202,
    "suspended (not closed) identities keep their history flowing",
  );
});
test("rate limiting: login brute force and API floods get 429 with Retry-After", async () => {
  let last;
  for (let i = 0; i < 12; i++)
    last = await S.call("/api/v1/integration/auth/login", {
      method: "POST",
      body: { email: "victim@demo.test", password: "guess-guess-guess" + i },
    });
  assert.equal(last.status, 429);
  assert.ok(+last.headers.get("retry-after") >= 1);
  let seen429 = false;
  for (let i = 0; i < 80 && !seen429; i++)
    seen429 = (await S.call("/api/v1/integration/roles")).status === 429;
  assert.ok(seen429, "API flood limited");
});
test("request hygiene: oversized body, invalid JSON and schema violations are refused without leaking internals", async () => {
  const big = await S.call("/api/v1/integration/events", {
    method: "POST",
    headers: { "X-Mau-Source": "vbl", "Content-Type": "application/json" },
    raw: "x".repeat(6 * 1024 * 1024),
  }).catch(() => ({ status: 413 }));
  assert.ok([413, 429].includes(big.status) || big.status === 401);
  const bad = await S.call("/api/v1/integration/auth/login", { method: "POST", raw: "{nope" });
  assert.ok([400, 429].includes(bad.status));
  const r = await S.call("/api/v1/integration/auth/login", { method: "POST", body: { email: 1 } });
  assert.ok([400, 429].includes(r.status));
  assert.ok(!/stack|at .*\.mjs/.test(r.text));
});
test("security headers: gateway pages are CSP-locked; subsystem CSPs are preserved, not weakened", async () => {
  const g = await S.call("/");
  assert.match(g.headers.get("content-security-policy"), /default-src 'none'/);
  assert.match(g.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const a = await S.call("/app");
  assert.match(a.headers.get("content-security-policy"), /script-src 'self'/);
  assert.doesNotMatch(a.headers.get("content-security-policy"), /unsafe-inline|unsafe-eval/);
  const v = await S.call("/vtl/");
  assert.match(v.headers.get("content-security-policy"), /frame-ancestors 'self'/);
  assert.equal((await S.call("/platform/..%2f..%2fpackage.json")).status, 404);
});
