import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../core/app.mjs";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-http-"));
const { server, registry } = await createApp({ dataDir: dir });
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const req = async (p, { token, body, method } = {}) => {
  const r = await fetch(base + p, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, json: await r.json().catch(() => null), text: null };
};
const login = async (u) =>
  (await req("/api/v1/auth/login", { body: { username: u, password: "vtl-dev" } })).json.token;
test.after(() => server.close());
test("health and static UI are served", async () => {
  assert.equal((await req("/api/v1/health")).json.services, registry.size);
  const r = await fetch(base + "/");
  assert.equal(r.status, 200);
  assert.match(await r.text(), /Virtual Technology Lab/);
});
test("authentication is required and bad credentials rejected", async () => {
  assert.equal((await req("/api/v1/services")).status, 401);
  assert.equal(
    (await req("/api/v1/auth/login", { body: { username: "student1", password: "nope" } })).status,
    401,
  );
  assert.equal((await req("/api/v1/services", { token: "x.y" })).status, 401);
});
test("role-filtered catalogue and enforcement of trainer-only services", async () => {
  const s = await login("student1"),
    t = await login("trainer1");
  const sl = (await req("/api/v1/services", { token: s })).json,
    tl = (await req("/api/v1/services", { token: t })).json;
  assert.ok(tl.length > sl.length);
  assert.ok(!sl.some((x) => x.id === "EVL-015"));
  const r = await req("/api/v1/services/EVL-015/run", { token: s, body: { input: {} } });
  assert.equal(r.status, 403);
});
test("run a service end-to-end, persistence of the attempt, and validation errors as 422", async () => {
  const s = await login("student1");
  const ok = await req("/api/v1/services/IPL-003/run", {
    token: s,
    body: { input: { cidr: "10.1.2.3/24", newPrefix: 26 } },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.result.subnetCount, 4);
  assert.equal(ok.json.attempt, 1);
  const again = await req("/api/v1/services/IPL-003/run", {
    token: s,
    body: { input: { cidr: "10.1.2.3/24", newPrefix: 26 } },
  });
  assert.equal(again.json.attempt, 2);
  const w = await req("/api/v1/workspace/IPL-003", { token: s });
  assert.equal(w.json.count, 2);
  assert.equal(w.json.last.input.newPrefix, 26);
  const bad = await req("/api/v1/services/IPL-003/run", {
    token: s,
    body: { input: { cidr: "999.1.1.1/8" } },
  });
  assert.equal(bad.status, 422);
  const nan = await req("/api/v1/services/IPL-003/run", {
    token: s,
    body: { input: { newPrefix: "abc" } },
  });
  assert.equal(nan.status, 422);
  assert.equal(
    (await req("/api/v1/services/NOPE-1/run", { token: s, body: { input: {} } })).status,
    404,
  );
});
test("learners are isolated at the HTTP layer", async () => {
  const s1 = await login("student1"),
    s2 = await login("student2");
  await req("/api/v1/services/IPL-003/run", {
    token: s1,
    body: { input: { cidr: "10.9.9.9/24" } },
  });
  const other = await req("/api/v1/workspace/IPL-003", { token: s2 });
  assert.notEqual(other.json?.last?.input?.cidr, "10.9.9.9/24");
  const probe = await req("/api/v1/services/SIM-004/run", {
    token: s2,
    body: { input: { learnerId: "student1" } },
  });
  assert.equal(probe.status, 403);
});
test("full learner → trainer workflow over HTTP, then audit chain verifies", async () => {
  const s = await login("student1"),
    t = await login("trainer1");
  const sub = await req("/api/v1/services/EVL-004/run", {
    token: s,
    body: {
      input: { action: "submit", taskId: "IPL-046", content: "LAN capstone report with evidence" },
    },
  });
  assert.equal(sub.json.result.version, 1);
  const rev = await req("/api/v1/services/EVL-007/run", {
    token: t,
    body: {
      input: {
        action: "review",
        learnerId: "student1",
        taskId: "IPL-046",
        version: 1,
        decision: "competent",
        comments: "Complete evidence and correct addressing.",
      },
    },
  });
  assert.equal(rev.json.result.status, "competent");
  const list = await req("/api/v1/services/EVL-004/run", {
    token: s,
    body: { input: { action: "list", taskId: "IPL-046" } },
  });
  assert.equal(list.json.result.feedback[0].decision, "competent");
  const v = await req("/api/v1/audit/verify", { token: t });
  assert.equal(v.json.ok, true);
  assert.ok(v.json.entries > 5);
  assert.equal((await req("/api/v1/audit/verify", { token: s })).status, 403);
});
