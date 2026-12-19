import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../core/app.mjs";
import { signRequest, signJwt, PORTAL_SECRET, PORTAL_JWT_SECRET } from "../core/portal.mjs";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-b2http-"));
const { server } = await createApp({ dataDir: dir });
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());
const j = async (p, { method, token, body, headers } = {}) => {
  const r = await fetch(base + p, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...headers,
    },
    body: body ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
  let json = null;
  try {
    json = await r.json();
  } catch {}
  return { status: r.status, json };
};
const login = async (u) =>
  (await j("/api/v1/auth/login", { body: { username: u, password: "vtl-dev" } })).json.token;
const signed = (method, p, body = "") => {
  const ts = String(Math.floor(Date.now() / 1000));
  return {
    "X-VTL-Timestamp": ts,
    "X-VTL-Signature": signRequest(PORTAL_SECRET(), ts, method, p, body),
  };
};
test("portal routes reject unsigned and badly signed requests, accept valid signatures", async () => {
  assert.equal((await j("/api/v1/portal/events")).status, 401);
  assert.equal(
    (
      await j("/api/v1/portal/events", {
        headers: {
          "X-VTL-Timestamp": String(Math.floor(Date.now() / 1000)),
          "X-VTL-Signature": "ab".repeat(32),
        },
      })
    ).status,
    401,
  );
  const ok = await j("/api/v1/portal/events", { headers: signed("GET", "/api/v1/portal/events") });
  assert.equal(ok.status, 200);
  assert.ok("head" in ok.json);
});
test("roster push is stored and a replayed signature on another body is refused", async () => {
  const body = JSON.stringify({
    users: [{ id: "new-stu", name: "N", role: "student", cohort: "X" }],
  });
  const h = signed("POST", "/api/v1/portal/roster", body);
  const r = await j("/api/v1/portal/roster", { body, headers: h });
  assert.equal(r.status, 200);
  const tampered = JSON.stringify({ users: [{ id: "evil", role: "admin" }] });
  assert.equal((await j("/api/v1/portal/roster", { body: tampered, headers: h })).status, 401);
  assert.equal(
    (
      await j("/api/v1/portal/roster", {
        body: JSON.stringify({ users: [{ id: "bad id" }] }),
        headers: signed(
          "POST",
          "/api/v1/portal/roster",
          JSON.stringify({ users: [{ id: "bad id" }] }),
        ),
      })
    ).status,
    422,
  );
});
test("roster push then admin runs AUT-105 manually: the workspace is provisioned", async () => {
  const a = await login("admin1");
  const r = await j("/api/v1/system/jobs/AUT-105/run", { method: "POST", token: a });
  assert.equal(r.status, 200);
  const out = JSON.stringify(r.json);
  assert.match(out, /new-stu/);
});
test("SSO exchange: valid portal JWT becomes a VTL session; tampered or unmapped is refused", async () => {
  const mk = (p) =>
    signJwt(
      { sub: "lec-1", name: "L", role: "lecturer", exp: Math.floor(Date.now() / 1000) + 600, ...p },
      PORTAL_JWT_SECRET(),
    );
  const ok = await j("/api/v1/portal/sso/exchange", { body: { jwt: mk({}) } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.user.role, "trainer");
  const cat = await j("/api/v1/services", { token: ok.json.token });
  assert.equal(cat.status, 200);
  assert.equal(
    (await j("/api/v1/portal/sso/exchange", { body: { jwt: mk({ role: "cleaner" }) } })).status,
    403,
  );
  const bad = mk({}).split(".");
  bad[2] = bad[2].replace(/.$/, bad[2].endsWith("A") ? "B" : "A");
  assert.equal(
    (await j("/api/v1/portal/sso/exchange", { body: { jwt: bad.join(".") } })).status,
    401,
  );
});
test("autopilot controls are admin-only; status lists the 21 jobs", async () => {
  const s = await login("student1"),
    a = await login("admin1");
  assert.equal(
    (await j("/api/v1/system/jobs/AUT-112/run", { method: "POST", token: s })).status,
    403,
  );
  const st = await j("/api/v1/system/status", { token: a });
  assert.equal(st.status, 200);
  assert.equal(Object.keys(st.json.jobs).length || st.json.jobs.length, 21);
});
test("register endpoint reports green/black/yellow/unbuilt totals with no broken feature", async () => {
  const t = await login("trainer1");
  const r = await j("/api/v1/register?refresh=1", { token: t });
  assert.equal(r.status, 200);
  assert.equal(r.json.totals.broken, 0);
  assert.ok(r.json.totals.built > 0);
  assert.equal(r.json.totals.unbuilt, 0, "the 20-item backlog is closed");
  assert.equal(r.json.totals.batch4, 20);
  assert.ok(r.json.rows.every((x) => ["BUILT", "BLACK", "PARTIAL", "UNBUILT"].includes(x.status)));
});
test("OpenAPI document covers every service and the audit chain still verifies after all of this", async () => {
  const t = await login("trainer1");
  const o = await j("/api/v1/openapi.json", { token: t });
  assert.equal(o.status, 200);
  assert.ok(Object.keys(o.json.paths).length >= 273);
  assert.equal((await j("/api/v1/audit/verify", { token: t })).json.ok, true);
});
