import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { startStack, ROOT } from "../helpers/stack.mjs";
let S, st;
before(async () => {
  S = await startStack();
  st = (await S.login("student@demo.test")).json;
});
after(async () => {
  await S.stop();
});
const waitState = async (name, want, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (S.gw.registry.get(name).state === want) return true;
    await new Promise((r) => setTimeout(r, 150));
  }
  return false;
};

test("VTL goes down: VBL keeps working, sign-in still succeeds (without a VTL token), gateway answers 503 for VTL only", async () => {
  await S.kill("vtl");
  assert.equal((await S.call("/app")).status, 200);
  assert.equal((await S.call("/api/v1/vbl/auth/me", { token: st.vbl.token })).status, 200);
  const v = await S.call("/vtl/");
  assert.equal(v.status, 503);
  assert.equal(v.json.service, "vtl");
  assert.equal(v.json.code, "service_unavailable");
  assert.equal(v.json.other_services_unaffected, true);
  const l = await S.login("trainer@demo.test");
  assert.equal(l.status, 200);
  assert.equal(l.json.vtl.access, false);
  assert.equal(l.json.vtl.reason, "vtl_unavailable");
  assert.ok(l.json.vbl.token);
  assert.ok(await waitState("vtl", "down"), "health monitor notices");
  const h = await S.call("/health/services");
  assert.equal(h.json.status, "degraded");
  assert.equal(h.json.services.vbl.state, "up");
  assert.equal((await S.call("/health/ready")).status, 200, "degraded is still ready");
  assert.equal((await S.call("/health/vtl")).status, 503);
  assert.ok(
    S.gw.store.get("SELECT 1 x FROM audit_log WHERE action='proxy.unavailable' AND target='vtl'"),
    "failure recorded in the audit trail",
  );
});
test("VTL comes back: service recovers without restarting VBL or the gateway", async () => {
  await S.restartVtl();
  assert.ok(await waitState("vtl", "up"));
  assert.equal((await S.call("/vtl/")).status, 200);
  const l = (await S.login("student@demo.test")).json;
  assert.equal(l.vtl.access, true);
});
test("VBL goes down: VTL keeps working for already signed-in users, gateway answers 503 for VBL only", async () => {
  const cur = (await S.login("student@demo.test")).json;
  await S.kill("vbl");
  assert.equal((await S.call("/api/v1/vtl/workspace", { token: cur.vtl.token })).status, 200);
  assert.equal((await S.call("/vtl/")).status, 200);
  const a = await S.call("/app");
  assert.equal(a.status, 503);
  assert.equal(a.json.service, "vbl");
  const l = await S.login("student@demo.test");
  assert.equal(l.status, 503, "unified sign-in needs VBL (credential authority) and says so");
  assert.equal(l.json.service, "vbl");
  assert.ok(await waitState("vbl", "down"));
  assert.equal((await S.call("/health/services")).json.status, "degraded");
  assert.equal((await S.call("/health/live")).status, 200, "gateway itself stays up");
});
test("both subsystems down: gateway stays up and reports down; recovery restores everything", async () => {
  await S.kill("vtl");
  assert.ok(await waitState("vtl", "down"));
  assert.equal((await S.call("/health/services")).json.status, "down");
  assert.equal((await S.call("/health/ready")).status, 503);
  assert.equal((await S.call("/health/live")).status, 200);
  assert.equal((await S.call("/")).status, 200, "platform home still loads");
  await S.restartVbl();
  await S.restartVtl();
  assert.ok(await waitState("vbl", "up"));
  assert.ok(await waitState("vtl", "up"));
  assert.equal((await S.call("/health/services")).json.status, "up");
});
test("graceful shutdown: SIGTERM to the launcher stops gateway, VTL and VBL cleanly (exit 0) and frees the ports", async () => {
  const ports = {
    MAU_GATEWAY_PORT: String(await freePort()),
    MAU_VBL_PORT: String(await freePort()),
    MAU_VTL_PORT: String(await freePort()),
  };
  const L = spawn(process.execPath, ["launcher/platform.mjs", "start", "--mode", "demo"], {
    cwd: ROOT,
    env: { ...process.env, ...ports, MAU_DATA_DIR: `data-test-${process.pid}` },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  L.stdout.on("data", (d) => (out += d));
  L.stderr.on("data", (d) => (out += d));
  const end = Date.now() + 40000;
  while (!/Ctrl-C to stop/.test(out) && Date.now() < end)
    await new Promise((r) => setTimeout(r, 200));
  assert.match(out, /OK\s+vbl/);
  assert.match(out, /OK\s+vtl/);
  assert.match(out, /OK\s+gateway/);
  assert.equal(
    (
      await fetch(`http://127.0.0.1:${ports.MAU_GATEWAY_PORT}/health/services`).then((r) =>
        r.json(),
      )
    ).status,
    "up",
  );
  L.kill("SIGTERM");
  const code = await new Promise((r) => L.once("exit", r));
  assert.equal(code, 0, out);
  assert.match(out, /gateway stopped[\s\S]*vtl stopped[\s\S]*vbl stopped/);
  for (const p of Object.values(ports))
    await assert.rejects(
      fetch(`http://127.0.0.1:${p}/`, { signal: AbortSignal.timeout(800) }),
      "port released",
    );
  (await import("node:fs")).rmSync(`${ROOT}/data-test-${process.pid}`, {
    recursive: true,
    force: true,
  });
});
test("independent startup: gateway-only and VTL-only targets start without the others", async () => {
  const p = {
      MAU_GATEWAY_PORT: String(await freePort()),
      MAU_VBL_PORT: String(await freePort()),
      MAU_VTL_PORT: String(await freePort()),
    },
    run = async (target, url) => {
      const L = spawn(process.execPath, ["launcher/platform.mjs", "start", target], {
        cwd: ROOT,
        env: { ...process.env, ...p, MAU_DATA_DIR: `data-test-${process.pid}-${target}` },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let o = "";
      L.stdout.on("data", (d) => (o += d));
      L.stderr.on("data", (d) => (o += d));
      const end = Date.now() + 40000;
      while (!/Ctrl-C to stop/.test(o) && Date.now() < end)
        await new Promise((r) => setTimeout(r, 200));
      const ok = (await fetch(url).catch(() => ({ ok: false }))).ok;
      L.kill("SIGTERM");
      await new Promise((r) => L.once("exit", r));
      (await import("node:fs")).rmSync(`${ROOT}/data-test-${process.pid}-${target}`, {
        recursive: true,
        force: true,
      });
      return { ok, o };
    };
  const v = await run("vtl", `http://127.0.0.1:${p.MAU_VTL_PORT}/vtl/api/v1/health`);
  assert.ok(v.ok, v.o);
  const g = await run("gateway", `http://127.0.0.1:${p.MAU_GATEWAY_PORT}/health/live`);
  assert.ok(g.ok, g.o);
  assert.match(g.o, /OK\s+gateway/);
});
test("VTL roster provisioning goes through VTL's own signed portal route (and the VTL event feed is readable)", async () => {
  const adm = (await S.login("admin@demo.test")).json,
    root = (await S.login("root@demo.test")).json;
  const r = await S.call("/api/v1/integration/provision/vtl", {
    method: "POST",
    token: adm.vbl.token,
    body: { unified_ids: [st.unified.unified_id, adm.unified.unified_id] },
  });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.vtl_status, 200);
  assert.equal(r.json.eligible, 2);
  assert.equal(
    (
      await S.call("/api/v1/integration/provision/vtl", {
        method: "POST",
        token: st.vbl.token,
        body: { unified_ids: [st.unified.unified_id] },
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await S.call("/api/v1/integration/provision/vtl", {
        method: "POST",
        token: adm.vbl.token,
        body: { unified_ids: ["mp_nope"] },
      })
    ).status,
    404,
  );
  const p = await S.gw.poller.pollOnce();
  assert.equal(p.ok, true, JSON.stringify(p));
  assert.ok(p.head >= 1, "VTL recorded the roster event");
  const good = S.gw.cfg.secrets.vtlPortal;
  S.gw.cfg.secrets.vtlPortal = "x".repeat(40);
  try {
    assert.equal((await S.gw.poller.pollOnce()).ok, false, "wrong portal secret is refused by VTL");
  } finally {
    S.gw.cfg.secrets.vtlPortal = good;
  }
});
test("REAL VTL work flows into the integration contract: student submits, trainer decides, poller relays a competency decision (and keeps the raw event)", async () => {
  const stu = (await S.login("student@demo.test")).json,
    trn = (await S.login("trainer@demo.test")).json,
    run = (tok, id, input) =>
      S.call(`/api/v1/vtl/services/${id}/run`, { method: "POST", token: tok, body: { input } });
  const task = `int-task-${Date.now()}`;
  assert.equal(
    (
      await run(stu.vtl.token, "EVL-004", {
        action: "submit",
        taskId: task,
        content: "VLSM plan for three sites: 10.0.0.0/24 split into /26 blocks ...",
        note: "first attempt",
        maxVersions: 10,
      })
    ).status,
    200,
  );
  const rev = await run(trn.vtl.token, "EVL-007", {
    action: "review",
    learnerId: stu.unified.unified_id,
    taskId: task,
    version: 1,
    decision: "competent",
    comments: "Plan is correct and well documented.",
  });
  assert.equal(rev.status, 200, rev.text.slice(0, 300));
  const p = await S.gw.poller.pollOnce();
  assert.equal(p.ok, true);
  assert.ok(p.stored >= 2, JSON.stringify(p));
  assert.ok(p.relayed >= 1, `assessment.decision relayed: ${JSON.stringify(p)}`);
  const items = (
    await S.call("/api/v1/integration/data/assessment", { token: stu.vbl.token })
  ).json.items.filter((r) => r.source === "vtl");
  assert.ok(items.length >= 1);
  const d = items[0].data;
  assert.equal(d.result_kind, "competency_decision");
  assert.equal(d.outcome, "competent");
  assert.equal(d.official, false);
  assert.equal(d.assessor_unified_id, trn.unified.unified_id);
  assert.equal(d.unified_id, stu.unified.unified_id);
  const raw = (
    await S.call("/api/v1/integration/data/vtl-events", {
      token: (await S.login("admin@demo.test")).json.vbl.token,
    })
  ).json.items;
  assert.ok(
    raw.some((e) => e.event.type === "submission.create") &&
      raw.some((e) => e.event.type === "assessment.decision"),
    "raw VTL events preserved",
  );
  assert.equal(
    (await S.gw.poller.pollOnce()).relayed,
    0,
    "re-polling does not duplicate (cursor + idempotent event ids)",
  );
});
const freePort = () =>
  new Promise((ok) => {
    import("node:net").then(({ default: net }) => {
      const s = net.createServer();
      s.listen(0, "127.0.0.1", () => {
        const p = s.address().port;
        s.close(() => ok(p));
      });
    });
  });
