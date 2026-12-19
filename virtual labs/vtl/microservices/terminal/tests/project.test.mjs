// Regression tests for the terminal fixes, plus the "build and run a real project" workflow:
// git repositories, starter projects, per-learner ports, and the browser preview.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import { createTerminalApp } from "../app.mjs";
import { issueToken } from "../../_common/auth.mjs";
import { wsConnect } from "../../_common/ws.mjs";
import { httpsJson, clearRegistryCache } from "../packages.mjs";
import { attachTerminalProxy } from "../../../core/lib/proxy.mjs";

const SECRET = "project-secret";
const users = {
  ana: { id: "ana", name: "Ana", role: "student" },
  ben: { id: "ben", name: "Ben", role: "student" },
};
const tok = (u) => issueToken(SECRET, u, 3600);
let app;
let base;
let port;
let tmp;
let pvPort;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const strip = (x) => x.replace(/\x1b\][^\x07]*\x07/g, "").replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");

async function api(user, method, p, body) {
  const res = await fetch(`${base}/api/v1/terminal${p}`, {
    method,
    headers: {
      Authorization: `Bearer ${tok(user)}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* none */
  }
  return { status: res.status, data };
}
async function openTerm(user) {
  const id = (await api(user, "POST", "/sessions", {})).data.id;
  const ws = await wsConnect(`ws://127.0.0.1:${port}/ws/terminal/${id}?token=${tok(user)}`);
  const t = { ws, id, out: "", msgs: [] };
  ws.on("message", (txt) => {
    const m = JSON.parse(txt);
    t.msgs.push(m);
    if (m.t === "ready") t.out += strip(m.replay || "");
    if (m.t === "out") t.out += strip(m.d);
  });
  t.send = (d) => ws.sendJson({ t: "in", d });
  t.waitFor = (re, ms = 20000) =>
    new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => {
        const m = re.exec(t.out);
        if (m) return resolve(m);
        if (Date.now() - t0 > ms) return reject(new Error(`timeout ${re}\n${t.out.slice(-1500)}`));
        return setTimeout(tick, 40);
      };
      tick();
    });
  t.end = async () => {
    try {
      ws.close();
    } catch {
      /* gone */
    }
    await api(user, "DELETE", `/sessions/${id}`);
    await sleep(300);
  };
  t.run = async (cmd) => {
    const mark = `E${Math.random().toString(36).slice(2, 8)}`;
    t.send(`${cmd}\necho ${mark}-$?\n`);
    const m = await t.waitFor(new RegExp(`${mark}-(\\d+)`));
    return Number(m[1]);
  };
  await t.waitFor(/learner@vtl/);
  return t;
}
const preview = (p, opts = {}) =>
  fetch(`http://127.0.0.1:${pvPort}${p}`, { redirect: "manual", ...opts });
async function previewPath(user, p, rel = "/") {
  const r = await api(user, "POST", "/preview", { port: p, path: rel });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.path;
}
async function waitPort(user, p, ms = 20000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const r = await api(user, "GET", "/ports");
    if (r.data.ports.some((x) => x.port === p)) return;
    await sleep(250);
  }
  throw new Error(`port ${p} never listened`);
}

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-proj-"));
  fs.chmodSync(tmp, 0o755);
  app = await createTerminalApp(
    {
      dataDir: tmp,
      workspacesDir: path.join(tmp, "workspaces"),
      auditFile: path.join(tmp, "audit.jsonl"),
      port: 0,
      proxyPort: 0,
      previewPort: 0,
      host: "127.0.0.1",
      secret: SECRET,
      log: { info() {}, warn() {}, error() {}, debug() {} },
    },
    {},
  );
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  port = app.server.address().port;
  base = `http://127.0.0.1:${port}`;
  pvPort = app.cfg.previewPort;
});
after(async () => {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("welcome banner: still shown after background jobs rewrite the shell files", async () => {
  await Promise.all([
    api(users.ana, "GET", "/packages/npm?cwd=projects/none"),
    api(users.ana, "GET", "/me"),
    api(users.ana, "GET", "/runtimes"),
  ]);
  for (let i = 0; i < 2; i++) {
    const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
    const bg = api(users.ana, "GET", "/runtimes"); // a background job preparing the workspace while the shell starts
    const ws = await wsConnect(`ws://127.0.0.1:${port}/ws/terminal/${id}?token=${tok(users.ana)}`);
    let out = "";
    ws.on("message", (txt) => {
      const m = JSON.parse(txt);
      if (m.t === "out") out += strip(m.d);
      if (m.t === "ready") out += strip(m.replay || "");
    });
    await bg;
    const t0 = Date.now();
    while (!/learner@vtl/.test(out) && Date.now() - t0 < 15000) await sleep(50);
    assert.match(out, /MAU Virtual Technology Lab terminal/, `banner missing on terminal ${i}`);
    ws.close();
    await api(users.ana, "DELETE", `/sessions/${id}`);
  }
});

test("npm panel: a project folder that does not exist yet is an empty list, not a 404", async () => {
  const r = await api(users.ben, "GET", "/packages/npm?cwd=projects/scratch");
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.packages, []);
});

test("registry look-up: gzip record bigger than the old 2 MB limit works, and is cached", async () => {
  const big = JSON.stringify({
    name: "scipy",
    releases: Object.fromEntries(
      Array.from({ length: 40000 }, (_, i) => [
        `1.${i}.0`,
        [{ filename: `scipy-1.${i}.0-cp312-manylinux.whl`, digests: { sha256: "a".repeat(64) } }],
      ]),
    ),
  });
  assert.ok(big.length > 2.5 * 1048576, `fixture is ${big.length} bytes`);
  const gz = zlib.gzipSync(big);
  let hits = 0;
  let sawGzip = false;
  const srv = http.createServer((req, res) => {
    hits++;
    sawGzip = /gzip/.test(req.headers["accept-encoding"] || "");
    res.writeHead(200, { "Content-Type": "application/json", "Content-Encoding": "gzip" });
    res.end(gz);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    clearRegistryCache();
    const url = `http://127.0.0.1:${srv.address().port}/pypi/scipy/json`;
    const opts = { allowedHosts: ["127.0.0.1"], plain: true };
    const a = await httpsJson(url, opts);
    assert.equal(Object.keys(a.releases).length, 40000);
    assert.ok(sawGzip);
    await httpsJson(url, opts);
    assert.equal(hits, 1, "second call is served from the cache");
    await assert.rejects(httpsJson(url, { ...opts, maxBytes: 1000, ttlMs: 0 }), /too large/);
  } finally {
    srv.close();
  }
});

test("installed-packages list is never stale after a terminal install", async () => {
  const first = await api(users.ben, "GET", "/packages/pip");
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.ok(!first.data.packages.some((p) => p.name.toLowerCase() === "zz-fake-pkg"));
  const t = await openTerm(users.ben);
  assert.equal(
    await t.run(
      'd=$(ls -d ~/.venv/lib/python*/site-packages) && mkdir -p $d/zz_fake_pkg-1.0.dist-info && printf "Metadata-Version: 2.1\\nName: zz-fake-pkg\\nVersion: 1.0\\n" > $d/zz_fake_pkg-1.0.dist-info/METADATA',
    ),
    0,
  );
  const after = await api(users.ben, "GET", "/packages/pip"); // no fresh flag: the cache must notice by itself
  assert.ok(
    after.data.packages.some((p) => p.name.toLowerCase() === "zz-fake-pkg"),
    "new package missing from the list",
  );
  await t.end();
});

test("workspace folder recreated while the service runs: ownership and write access are repaired", async (tctx) => {
  if (process.getuid?.() !== 0) return tctx.skip("needs root to observe ownership");
  const t1 = await openTerm(users.ana);
  assert.equal(await t1.run("touch ~/projects/a.txt"), 0);
  await t1.end();
  fs.rmSync(path.join(app.cfg.workspacesDir, "ana"), { recursive: true, force: true });
  fs.mkdirSync(path.join(app.cfg.workspacesDir, "ana"), { recursive: true }); // recreated by root, wrong owner and mode
  const t2 = await openTerm(users.ana);
  assert.equal(
    await t2.run(
      "touch ~/projects/b.txt && echo ok > ~/.cache/x && git config --global user.name >/dev/null",
    ),
    0,
    t2.out.slice(-600),
  );
  const st = fs.statSync(path.join(app.cfg.workspacesDir, "ana", "projects"));
  assert.equal(st.uid, app.manager.ids({ id: "ana" }).uid);
  await t2.end();
});

test("proxy: a connection reset on a GET is retried; a POST is not replayed; a dead service gives a clean 502", async () => {
  let n = 0;
  const up = http.createServer((req, res) => {
    n++;
    if (req.url.startsWith("/api/v1/terminal/flaky") && n === 1) {
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ n, m: req.method }));
  });
  await new Promise((r) => up.listen(0, "127.0.0.1", r));
  const front = http.createServer((q, s) => {
    s.writeHead(404);
    s.end();
  });
  const handle = attachTerminalProxy(front, { target: `http://127.0.0.1:${up.address().port}` });
  await new Promise((r) => front.listen(0, "127.0.0.1", r));
  const url = (p) => `http://127.0.0.1:${front.address().port}${p}`;
  try {
    const r = await fetch(url("/api/v1/terminal/flaky"));
    assert.equal(r.status, 200);
    assert.ok(handle.stats.retried >= 1);
    n = 0;
    const post = await fetch(url("/api/v1/terminal/flaky"), { method: "POST", body: "{}" });
    assert.equal(post.status, 502, "a POST must not be replayed after the connection dropped"); // first request is reset, no retry
  } finally {
    /* fall through to the dead-service check */
  }
  up.close();
  up.closeAllConnections?.();
  const dead = await fetch(url("/api/v1/terminal/me"));
  assert.equal(dead.status, 502);
  assert.match((await dead.json()).error, /not reachable/);
  front.close();
});

test("every learner gets their own $PORT", async () => {
  const a = (await api(users.ana, "GET", "/me")).data.preview.yourPort;
  const b = (await api(users.ben, "GET", "/me")).data.preview.yourPort;
  assert.ok(a >= 1024 && b >= 1024 && a !== b);
  const t = await openTerm(users.ana);
  t.send("echo port=$PORT\n");
  await t.waitFor(new RegExp(`port=${a}`));
  await t.end();
});

test("a student creates a repository, a project, commits and runs it; the browser preview shows it", async (tctx) => {
  const t = await openTerm(users.ana);
  const myPort = (await api(users.ana, "GET", "/me")).data.preview.yourPort;
  // repository from nothing
  assert.equal(await t.run("vtl init site --web"), 0, t.out.slice(-800));
  assert.equal(
    await t.run(
      'cd ~/projects/site && git log --oneline | grep -q "Initial commit" && test -f index.html && git status --porcelain | wc -l | grep -qx 0',
    ),
    0,
    t.out.slice(-800),
  );
  // edit, commit again
  assert.equal(
    await t.run(
      'echo "<p id=hi>Hello from my site</p>" >> index.html && git add -A && git commit -qm "Add greeting" && git log --oneline | wc -l | grep -qx 2',
    ),
    0,
  );
  // run it
  t.send("vtl serve . &\n");
  await waitPort(users.ana, myPort);
  const p = await previewPath(users.ana, myPort);
  const r = await preview(p);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/html/);
  assert.match(await r.text(), /Hello from my site/);
  // root-relative request resolved through the cookie set by the first visit
  const cookie = r.headers.get("set-cookie").split(";")[0];
  const css = await preview("/style.css", { headers: { cookie } });
  assert.equal(css.status, 200);
  assert.match(css.headers.get("content-type"), /text\/css/);
  // no trailing slash is redirected, so relative links keep working
  const noSlash = await preview(p.replace(/\/$/, ""));
  assert.equal(noSlash.status, 302);
  // the lab's own token is not a preview key, and a preview key is not an API token
  assert.equal((await preview(`/${tok(users.ana)}/${myPort}/`)).status, 401);
  const asApi = await fetch(`${base}/api/v1/terminal/me`, {
    headers: { Authorization: `Bearer ${p.split("/")[1]}` },
  });
  assert.equal(asApi.status, 401);
  await t.end();
});

test("preview only reaches the learner's own programs", async () => {
  const foreign = http.createServer((q, s) => s.end("secret of the host"));
  await new Promise((r) => foreign.listen(0, "127.0.0.1", r));
  const fp = foreign.address().port;
  try {
    // a port that something else owns: refused, never proxied
    const p = await previewPath(users.ana, fp);
    const r = await preview(p);
    assert.equal(r.status, 502);
    assert.doesNotMatch(await r.text(), /secret of the host/);
    // the lab's own ports are refused outright
    assert.equal((await api(users.ana, "POST", "/preview", { port: app.cfg.port })).status, 400);
    // Ben cannot see Ana's server even with a valid key of his own
    const ta = await openTerm(users.ana);
    const ap = (await api(users.ana, "GET", "/me")).data.preview.yourPort;
    ta.send("python3 -m http.server $PORT --bind 127.0.0.1 >/dev/null 2>&1 &\n");
    await waitPort(users.ana, ap);
    assert.equal((await preview(await previewPath(users.ben, ap))).status, 502);
    const own = await preview(await previewPath(users.ana, ap));
    assert.equal(own.status, 200);
    await ta.end();
  } finally {
    foreign.close();
  }
});

test("a Node web app answers through the preview, including a fetch from its own page and WebSocket-free redirects", async () => {
  const t = await openTerm(users.ben);
  const myPort = (await api(users.ben, "GET", "/me")).data.preview.yourPort;
  const app1 = `const http=require('http');http.createServer((q,s)=>{if(q.url==='/go'){s.writeHead(302,{Location:'/api/hello'});return s.end();}if(q.url==='/api/hello'){s.setHeader('Content-Type','application/json');return s.end(JSON.stringify({hello:'world',host:q.headers.host}));}s.setHeader('Content-Type','text/html');s.end('<h1>node app</h1>');}).listen(process.env.PORT,'0.0.0.0',()=>console.log('up'));`;
  assert.equal(
    await t.run(`mkdir -p ~/projects/n && cat > ~/projects/n/server.js <<'EOF'\n${app1}\nEOF`),
    0,
  );
  t.send("cd ~/projects/n && node server.js &\n");
  await waitPort(users.ben, myPort);
  const p = await previewPath(users.ben, myPort);
  const home = await preview(p);
  assert.match(await home.text(), /node app/);
  const cookie = home.headers.get("set-cookie").split(";")[0];
  const api1 = await preview("/api/hello", { headers: { cookie } }); // what the page's fetch('/api/hello') sends
  assert.deepEqual((await api1.json()).hello, "world");
  const redir = await preview(`${p}go`.replace(/\/$/, ""));
  const red2 = await preview(`${p}go`);
  assert.equal(red2.status, 302);
  assert.ok(
    red2.headers.get("location").startsWith(p.replace(/\/$/, "")),
    `redirect stays inside the preview: ${red2.headers.get("location")}`,
  );
  void redir;
  await t.end();
});

test("a taken port gives the learner a clear message", async () => {
  const t = await openTerm(users.ana);
  const myPort = (await api(users.ana, "GET", "/me")).data.preview.yourPort;
  t.send(`node -e "require('http').createServer().listen(${myPort},'0.0.0.0')" &\n`);
  await waitPort(users.ana, myPort);
  t.send(`node -e "require('http').createServer().listen(${myPort})"\n`);
  const t0 = Date.now();
  while (
    !t.msgs.some((m) => m.t === "warn" && /already taken/.test(m.msg)) &&
    Date.now() - t0 < 15000
  )
    await sleep(100);
  assert.ok(
    t.msgs.some((m) => m.t === "warn" && /PORT=/.test(m.msg)),
    "no port hint was sent",
  );
  await t.end();
});

test("template with git: the project is a repository from its first minute", async () => {
  const r = await api(users.ben, "POST", "/workspace/templates/git-starter", { name: "repo1" });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.equal(r.data.gitInit?.ok, true, JSON.stringify(r.data));
  const t = await openTerm(users.ben);
  assert.equal(
    await t.run(
      'cd ~/projects/repo1 && git log --oneline | grep -q "Initial commit" && git branch --show-current | grep -qx main',
    ),
    0,
    t.out.slice(-500),
  );
  await t.end();
});
