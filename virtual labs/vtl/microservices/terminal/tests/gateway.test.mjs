// Browser -> VTL core (real login, real token) -> proxy -> terminal service -> real PTY shell, over HTTP and WebSocket.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";

process.env.VTL_SECRET = "gateway-test-secret";
const { createApp } = await import("../../../core/app.mjs");
const { createTerminalApp } = await import("../app.mjs");
const { wsConnect } = await import("../../_common/ws.mjs");

let core;
let termApp;
let tmp;
let corePort;
let token;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-gw-"));
  fs.chmodSync(tmp, 0o755);
  termApp = await createTerminalApp(
    {
      dataDir: tmp,
      workspacesDir: path.join(tmp, "workspaces"),
      auditFile: path.join(tmp, "audit.jsonl"),
      port: 0,
      proxyPort: 0,
      secret: "gateway-test-secret",
      log: { info() {}, warn() {}, error() {}, debug() {} },
    },
    {},
  );
  await new Promise((r) => termApp.server.listen(0, "127.0.0.1", r));
  process.env.VTL_TERMINAL_URL = `http://127.0.0.1:${termApp.server.address().port}`;
  core = await createApp({ only: ["IPL-003"], dataDir: path.join(tmp, "core") });
  await new Promise((r) => core.server.listen(0, "127.0.0.1", r));
  corePort = core.server.address().port;
  const login = await fetch(`http://127.0.0.1:${corePort}/api/v1/auth/login`, {
    method: "POST",
    body: JSON.stringify({ username: "student1", password: "vtl-dev" }),
  }).then((r) => r.json());
  token = login.token;
});

after(async () => {
  await new Promise((r) => core.server.close(r));
  await termApp.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const call = (p, opts = {}) =>
  fetch(`http://127.0.0.1:${corePort}/api/v1/terminal${p}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });

test("a core-issued login token is accepted by the terminal service through the proxy", async () => {
  const r = await call("/me");
  assert.equal(r.status, 200);
  const me = await r.json();
  assert.equal(me.user.id, "student1");
  assert.equal((await fetch(`http://127.0.0.1:${corePort}/api/v1/terminal/me`)).status, 401);
});

test("core routes keep working next to the proxy", async () => {
  const r = await fetch(`http://127.0.0.1:${corePort}/api/v1/services`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(r.status, 200);
  assert.ok((await r.json()).length >= 1);
});

test("files: write, read, download streams through the proxy", async () => {
  const w = await call("/files/content", {
    method: "PUT",
    body: JSON.stringify({ path: "projects/gw/hello.txt", content: "via gateway\n" }),
  });
  assert.equal(w.status, 200);
  const d = await call("/files/download?path=projects/gw/hello.txt");
  assert.equal(await d.text(), "via gateway\n");
  const up = await call("/files/upload?dir=projects/gw&name=raw.bin", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream" },
    body: Buffer.alloc(300000, 7),
  });
  assert.equal(up.status, 201);
  assert.equal((await call("/files/content?path=projects/gw/raw.bin")).status, 200);
});

test("WebSocket shell works through the proxy, including resize", async () => {
  const s = await (
    await call("/sessions", { method: "POST", body: JSON.stringify({ cols: 90, rows: 25 }) })
  ).json();
  const ws = await wsConnect(`ws://127.0.0.1:${corePort}/ws/terminal/${s.id}?token=${token}`);
  let out = "";
  ws.on("message", (txt) => {
    const m = JSON.parse(txt);
    if (m.t === "out") out += m.d;
    if (m.t === "ready") out += m.replay;
  });
  const wait = async (re, ms = 10000) => {
    const t0 = Date.now();
    while (!re.test(out)) {
      if (Date.now() - t0 > ms) throw new Error(`timeout ${re}: ${out.slice(-400)}`);
      await new Promise((r) => setTimeout(r, 40));
    }
  };
  await wait(/vtl/);
  ws.sendJson({ t: "in", d: "echo GW-$((20+22)); stty size\n" });
  await wait(/GW-42/);
  await wait(/25 90/);
  ws.close();
  assert.equal((await call(`/sessions/${s.id}`, { method: "DELETE" })).status, 200);
});

test("bad socket token is refused at the gateway edge, unknown ws paths still go to core handlers", async () => {
  await assert.rejects(
    () => wsConnect(`ws://127.0.0.1:${corePort}/ws/terminal/tabc123?token=bad`),
    /401|404/,
  );
  await assert.rejects(
    () => wsConnect(`ws://127.0.0.1:${corePort}/ws/collab?doc=x&token=bad`),
    /401|404/,
  );
});

test("with the terminal service down the gateway answers 502 with a readable message", async () => {
  const saved = process.env.VTL_TERMINAL_URL;
  const { attachTerminalProxy } = await import("../../../core/lib/proxy.mjs");
  const srv = http.createServer((req, res) => {
    res.writeHead(200);
    res.end("core");
  });
  attachTerminalProxy(srv, { target: "http://127.0.0.1:1" });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/v1/terminal/me`);
  assert.equal(r.status, 502);
  assert.match((await r.json()).error, /not reachable/);
  assert.equal(await (await fetch(`http://127.0.0.1:${srv.address().port}/other`)).text(), "core");
  const off = http.createServer((q, s) => {
    s.writeHead(200);
    s.end("core");
  });
  attachTerminalProxy(off, { target: "off" });
  await new Promise((r2) => off.listen(0, "127.0.0.1", r2));
  assert.equal(
    (await fetch(`http://127.0.0.1:${off.address().port}/api/v1/terminal/me`)).status,
    503,
  );
  await new Promise((r2) => srv.close(r2));
  await new Promise((r2) => off.close(r2));
  process.env.VTL_TERMINAL_URL = saved;
});
