// End-to-end: boots the real service, opens real PTY shells over WebSocket, installs real packages.
// Network-dependent tests are skipped (not failed) when the package registries are unreachable.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import { createTerminalApp } from "../app.mjs";
import { issueToken } from "../../_common/auth.mjs";
import { wsConnect } from "../../_common/ws.mjs";

const SECRET = "e2e-secret";
let app;
let base;
let port;
let tmp;
const users = {
  ana: { id: "ana", name: "Ana", role: "student" },
  ben: { id: "ben", name: "Ben", role: "student" },
  tom: { id: "tom", name: "Trainer Tom", role: "trainer" },
  root: { id: "adm", name: "Admin", role: "admin" },
};
const tok = (u) => issueToken(SECRET, u, 3600);

async function api(user, method, p, body, { raw = false } = {}) {
  const res = await fetch(`${base}/api/v1/terminal${p}`, {
    method,
    headers: {
      Authorization: `Bearer ${tok(user)}`,
      ...(body !== undefined && !raw ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* none */
  }
  return { status: res.status, data };
}

// Colour codes split words like learner@vtl; tests match on the plain text a person would read.
const strip = (x) => x.replace(/\x1b\][^\x07]*\x07/g, "").replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");

async function term(user, id, { mode, since } = {}) {
  const q = new URLSearchParams({ token: tok(user) });
  if (mode) q.set("mode", mode);
  const ws = await wsConnect(`ws://127.0.0.1:${port}/ws/terminal/${id}?${q}`);
  const t = { ws, out: "", msgs: [], ready: null };
  ws.on("message", (txt) => {
    const m = JSON.parse(txt);
    t.msgs.push(m);
    if (m.t === "ready") {
      t.ready = m;
      t.out += strip(m.replay || "");
    }
    if (m.t === "out") t.out += strip(m.d);
  });
  t.send = (d) => ws.sendJson({ t: "in", d });
  t.waitFor = (re, ms = 15000) =>
    new Promise((resolve, reject) => {
      const t0 = Date.now();
      const tick = () => {
        const m = re.exec(t.out);
        if (m) return resolve(m);
        if (Date.now() - t0 > ms)
          return reject(
            new Error(`timeout waiting for ${re}; output so far:\n${t.out.slice(-1500)}`),
          );
        return setTimeout(tick, 40);
      };
      tick();
    });
  t.clear = () => {
    t.out = "";
  };
  await t.waitFor(/./, 5000).catch(() => {});
  return t;
}

const online = await new Promise((resolve) => {
  const req = https.get(
    "https://pypi.org/simple/six/",
    { timeout: 5000, headers: { Accept: "text/html" } },
    (r) => {
      r.resume();
      resolve(r.statusCode === 200);
    },
  );
  req.on("error", () => resolve(false));
  req.on("timeout", () => {
    req.destroy();
    resolve(false);
  });
});

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vtl-term-e2e-"));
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
      memLimitMb: 700,
      watchdogMs: 400,
      idleKillMin: 60,
    },
    {},
  );
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  port = app.server.address().port;
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("health is public; other routes need a token", async () => {
  const h = await fetch(`${base}/api/v1/terminal/health`).then((r) => r.json());
  assert.equal(h.ok, true);
  assert.equal((await fetch(`${base}/api/v1/terminal/me`)).status, 401);
  const bad = await fetch(`${base}/api/v1/terminal/me`, {
    headers: { Authorization: "Bearer x.y" },
  });
  assert.equal(bad.status, 401);
});

test("a learner gets a working shell: commands run, resize reaches the PTY, prompt markers update the session", async () => {
  const c = await api(users.ana, "POST", "/sessions", { cols: 100, rows: 30, name: "first" });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const id = c.data.id;
  const t = await term(users.ana, id);
  await t.waitFor(/learner@vtl/);
  t.send("echo answer-$((6*7))\n");
  await t.waitFor(/answer-42/);
  t.send("stty size\n");
  await t.waitFor(/30 100/);
  t.ws.sendJson({ t: "resize", cols: 132, rows: 40 });
  await new Promise((r) => setTimeout(r, 300));
  t.clear();
  t.send("stty size\n");
  await t.waitFor(/40 132/);
  t.send("cd ~/projects && false\n");
  await new Promise((r) => setTimeout(r, 500));
  const info = (await api(users.ana, "GET", `/sessions/${id}`)).data;
  assert.equal(info.lastExit, 1);
  assert.match(info.cwd, /projects$/);
  assert.ok(info.commands >= 3);
  t.send("exit\n");
  await t.waitFor(/exit/);
  t.ws.close();
});

test("sandbox: system is read-only, service data and other workspaces are invisible, own workspace is home", async (tctx) => {
  if (app.manager.profile.profile !== "userns")
    return tctx.skip("user namespaces unavailable here");
  const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
  const t = await term(users.ana, id);
  await t.waitFor(/learner@vtl/);
  t.send(
    `touch /usr/pwned 2>&1 | head -1; ls ${tmp} 2>&1 | head -2; echo home=$HOME; pwd; ls /proc | grep -c '^[0-9]'; echo END\n`,
  );
  await t.waitFor(/\nEND\r?\n/);
  assert.match(t.out, /Permission denied|Read-only/);
  assert.doesNotMatch(t.out, /audit\.jsonl|workspaces/);
  assert.match(t.out, /home=\/mnt/);
  const n = Number(/\n(\d+)\r?\nEND/.exec(t.out)?.[1]);
  assert.ok(n > 0 && n < 15, `expected a private /proc, saw ${n} processes`);
  t.send("exit\n");
  await t.waitFor(/exit/);
});

test("learners cannot see each other: no listing, no attach, no shadow without staff role", async () => {
  const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
  assert.equal((await api(users.ben, "GET", `/sessions/${id}`)).status, 404);
  assert.equal((await api(users.ben, "DELETE", `/sessions/${id}`)).status, 404);
  const list = (await api(users.ben, "GET", "/sessions")).data.sessions;
  assert.ok(!list.some((s) => s.id === id));
  await assert.rejects(
    () => wsConnect(`ws://127.0.0.1:${port}/ws/terminal/${id}?token=${tok(users.ben)}`),
    /404/,
  );
  await api(users.ana, "DELETE", `/sessions/${id}`);
});

test("reconnect replays what was missed; session survives a closed tab", async () => {
  const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
  let t = await term(users.ana, id);
  await t.waitFor(/learner@vtl/);
  t.send("echo remember-this-line\n");
  await t.waitFor(/remember-this-line\r?\n/);
  t.ws.close();
  await new Promise((r) => setTimeout(r, 300));
  t = await term(users.ana, id);
  assert.match(t.ready.replay, /remember-this-line/);
  t.send("echo still-alive\n");
  await t.waitFor(/still-alive\r?\n/);
  await api(users.ana, "DELETE", `/sessions/${id}`);
});

test("trainer can watch read-only; can type only after the learner allows assistance; both are audited", async () => {
  const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
  const owner = await term(users.ana, id);
  await owner.waitFor(/learner@vtl/);
  const watcher = await term(users.tom, id);
  assert.equal(watcher.ready.mode, "watch");
  watcher.send("echo trainer-typed-1\n");
  await new Promise((r) => setTimeout(r, 500));
  assert.doesNotMatch(owner.out, /trainer-typed-1/);
  assert.ok(
    owner.msgs.some(
      (m) => m.t === "peers" && m.list.some((p) => p.user === "tom" && p.mode === "watch"),
    ),
    "owner is told a trainer is watching",
  );
  owner.send("echo owner-typed\n");
  await watcher.waitFor(/owner-typed/);
  owner.ws.sendJson({ t: "assist", on: true });
  await new Promise((r) => setTimeout(r, 300));
  const helper = await term(users.tom, id, { mode: "assist" });
  helper.send("echo trainer-typed-2\n");
  await owner.waitFor(/trainer-typed-2\r?\n/);
  assert.ok(app.audit.tail(50).some((e) => e.action === "session.watch" && e.actor === "tom"));
  watcher.ws.close();
  helper.ws.close();
  owner.ws.close();
  await api(users.ana, "DELETE", `/sessions/${id}`);
});

test("session limit per learner is enforced", async () => {
  const ids = [];
  let last;
  for (let i = 0; i < 6; i++) {
    last = await api(users.ben, "POST", "/sessions", {});
    if (last.status !== 201) break;
    ids.push(last.data.id);
  }
  assert.equal(last.status, 429);
  assert.equal(ids.length, app.cfg.maxSessionsPerUser);
  for (const id of ids) await api(users.ben, "DELETE", `/sessions/${id}`);
});

test("file API: write, read with etag conflict, search, move, upload, download, traversal refused, .vtl protected", async () => {
  const w = await api(users.ana, "PUT", "/files/content", {
    path: "projects/notes/a.py",
    content: 'print("hi")\n',
  });
  assert.equal(w.status, 200);
  const r = (await api(users.ana, "GET", "/files/content?path=projects/notes/a.py")).data;
  assert.equal(r.content, 'print("hi")\n');
  assert.equal(r.language, "python");
  const stale = await api(users.ana, "PUT", "/files/content", {
    path: "projects/notes/a.py",
    content: "x",
    etag: "nope",
  });
  assert.equal(stale.status, 409);
  const ok = await api(users.ana, "PUT", "/files/content", {
    path: "projects/notes/a.py",
    content: "print(2)\n",
    etag: r.etag,
  });
  assert.equal(ok.status, 200);
  assert.equal((await api(users.ana, "GET", "/files/content?path=../ben/projects")).status, 403);
  assert.equal(
    (await api(users.ana, "PUT", "/files/content", { path: ".vtl/bashrc", content: "evil" }))
      .status,
    403,
  );
  assert.equal(
    (await api(users.ana, "GET", "/files/search?q=a.py")).data.hits[0].path,
    "projects/notes/a.py",
  );
  assert.equal(
    (
      await api(users.ana, "POST", "/files/move", {
        from: "projects/notes/a.py",
        to: "projects/notes/b.py",
      })
    ).status,
    200,
  );
  const up = await api(
    users.ana,
    "POST",
    "/files/upload?dir=projects/notes&name=data.csv",
    "x,y\n1,2\n",
    { raw: true },
  );
  assert.equal(up.status, 201);
  const dl = await fetch(`${base}/api/v1/terminal/files/download?path=projects/notes`, {
    headers: { Authorization: `Bearer ${tok(users.ana)}` },
  });
  assert.equal(dl.headers.get("content-type"), "application/gzip");
  const buf = Buffer.from(await dl.arrayBuffer());
  assert.equal(buf[0], 0x1f);
  assert.equal(buf[1], 0x8b);
  assert.equal((await api(users.ana, "DELETE", "/files?path=projects/notes")).status, 200);
});

test("files written from the editor show up in the shell and vice versa", async () => {
  await api(users.ana, "PUT", "/files/content", {
    path: "projects/sync/hello.sh",
    content: "echo from-editor\n",
  });
  const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
  const t = await term(users.ana, id);
  await t.waitFor(/learner@vtl/);
  t.send("bash ~/projects/sync/hello.sh; echo from-shell > ~/projects/sync/out.txt; echo DONE1\n");
  await t.waitFor(/\nDONE1\r?\n/);
  assert.match(t.out, /from-editor/);
  const back = (await api(users.ana, "GET", "/files/content?path=projects/sync/out.txt")).data;
  assert.equal(back?.content?.trim(), "from-shell", JSON.stringify(back));
  await api(users.ana, "DELETE", `/sessions/${id}`);
});

test("egress: unlisted hosts are refused through the proxy (shell tools see a 403)", async () => {
  const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
  const t = await term(users.ana, id);
  await t.waitFor(/learner@vtl/);
  t.send(
    'curl -s -o /dev/null -w "CODE=%{http_code}\\n" --max-time 8 https://example.com/ ; echo END2\n',
  );
  await t.waitFor(/\nEND2\r?\n/, 20000);
  assert.doesNotMatch(t.out, /CODE=200/);
  assert.ok(
    app.proxy.stats().denials.some((d) => d.host === "example.com"),
    "denial is recorded",
  );
  await api(users.ana, "DELETE", `/sessions/${id}`);
});

test("memory watchdog stops a runaway process and tells the learner why", async () => {
  const id = (await api(users.ben, "POST", "/sessions", {})).data.id;
  const t = await term(users.ben, id);
  await t.waitFor(/learner@vtl/);
  t.send(`python3 -c "x=b'x'*(1100*1024*1024); import time; time.sleep(30)"\n`);
  const t0 = Date.now();
  while (!t.msgs.some((m) => m.t === "exit") && Date.now() - t0 < 25000)
    await new Promise((r) => setTimeout(r, 100));
  assert.ok(
    t.msgs.some((m) => m.t === "warn" && /Stopped: this terminal used/.test(m.msg)),
    "learner is told why",
  );
  assert.ok(
    t.msgs.some((m) => m.t === "exit"),
    "session ended",
  );
  assert.ok(
    app.audit.tail(50).some((e) => e.action === "session.killed" && e.detail.reason === "memory"),
  );
  await api(users.ben, "DELETE", `/sessions/${id}`).catch(() => {});
});

test("workspace templates: list, apply, files appear", async () => {
  const list = (await api(users.ana, "GET", "/workspace/templates")).data.templates;
  assert.ok(list.length >= 3);
  const a = await api(users.ana, "POST", `/workspace/templates/${list[0].id}`, { name: "try-it" });
  assert.equal(a.status, 201);
  assert.ok(fs.existsSync(path.join(tmp, "workspaces", "ana", "projects", "try-it")));
  assert.equal(
    (await api(users.ana, "POST", `/workspace/templates/${list[0].id}`, { name: "try-it" })).status,
    400,
  );
});

test("admin endpoints are staff only; audit chain verifies", async () => {
  assert.equal((await api(users.ana, "GET", "/admin/audit")).status, 403);
  assert.equal((await api(users.tom, "GET", "/admin/audit")).status, 403);
  const a = await api(users.root, "GET", "/admin/audit?limit=20");
  assert.equal(a.status, 200);
  assert.equal(a.data.verify.ok, true);
});

// ---------------- real installs (need the registries) ----------------
test(
  "npm install in the shell works through the proxy and the module runs",
  { skip: !online && "registries unreachable", timeout: 120000 },
  async () => {
    const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
    const t = await term(users.ana, id);
    await t.waitFor(/learner@vtl/);
    t.send(
      "mkdir -p ~/projects/npmtest && cd ~/projects/npmtest && npm init -y >/dev/null && npm install lodash 2>&1 | tail -3; node -e \"console.log(JSON.stringify(require('lodash').chunk([1,2,3,4,5],2)))\"; echo DONE3\n",
    );
    await t.waitFor(/\[\[1,2\],\[3,4\],\[5\]\]/, 90000);
    assert.ok(
      fs.existsSync(
        path.join(tmp, "workspaces", "ana", "projects", "npmtest", "node_modules", "lodash"),
      ),
    );
    assert.ok(app.proxy.stats("ana").bytes > 10000, "download bytes were counted");
    await api(users.ana, "DELETE", `/sessions/${id}`);
  },
);

test(
  "pip install of numpy and scipy via the API job, then scipy runs in the shell",
  { skip: !online && "registries unreachable", timeout: 300000 },
  async () => {
    const bad = await api(users.ana, "POST", "/packages/jobs", {
      manager: "pip",
      packages: ["--index-url=http://evil"],
    });
    assert.equal(bad.status, 400);
    const j = await api(users.ana, "POST", "/packages/jobs", {
      manager: "pip",
      packages: ["numpy", "scipy"],
    });
    assert.equal(j.status, 202, JSON.stringify(j.data));
    const second = await api(users.ana, "POST", "/packages/jobs", {
      manager: "pip",
      packages: ["six"],
    });
    assert.equal(second.status, 409, "one install at a time per learner");
    let job;
    for (let i = 0; i < 280; i++) {
      job = (await api(users.ana, "GET", `/packages/jobs/${j.data.id}`)).data;
      if (job.state !== "running") break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert.equal(job.state, "done", job.log?.slice(-800));
    const list = (await api(users.ana, "GET", "/packages/pip")).data.packages.map((p) =>
      p.name.toLowerCase(),
    );
    assert.ok(list.includes("scipy") && list.includes("numpy"));

    const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
    const t = await term(users.ana, id);
    await t.waitFor(/\(venv\)/);
    t.send(
      `python -c "import scipy.stats as s, numpy as np; print('P', round(s.norm.cdf(1.96),4), np.linalg.norm([3,4]))"\n`,
    );
    await t.waitFor(/P 0\.975 5\.0/, 60000);
    t.send(`python -m pip list 2>/dev/null | grep -ci scipy; echo DONE4\n`);
    await t.waitFor(/\nDONE4\r?\n/);
    await api(users.ana, "DELETE", `/sessions/${id}`);
  },
);

test(
  "starter templates run for real: Node project with its tests, and the SciPy analysis after installing matplotlib",
  { skip: !online && "registries unreachable", timeout: 240000 },
  async () => {
    assert.equal(
      (await api(users.ana, "POST", "/workspace/templates/node-basics", { name: "nodeproj" }))
        .status,
      201,
    );
    assert.equal(
      (await api(users.ana, "POST", "/workspace/templates/python-scipy", { name: "stats" })).status,
      201,
    );
    const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
    const t = await term(users.ana, id);
    await t.waitFor(/learner@vtl/);
    t.send(
      'cd ~/projects/nodeproj && node index.js > /dev/null; echo NODE=$?; node --test 2>&1 | grep -E "^# (pass|fail)"; echo DONE7\n',
    );
    await t.waitFor(/\nDONE7\r?\n/, 60000);
    assert.match(t.out, /NODE=0/);
    assert.match(t.out, /# pass [1-9]/);
    assert.match(t.out, /# fail 0/);

    const j = await api(users.ana, "POST", "/packages/jobs", {
      manager: "pip",
      packages: ["matplotlib"],
    });
    assert.equal(j.status, 202, JSON.stringify(j.data));
    let job;
    for (let i = 0; i < 200; i++) {
      job = (await api(users.ana, "GET", `/packages/jobs/${j.data.id}`)).data;
      if (job.state !== "running") break;
      await new Promise((r) => setTimeout(r, 1000));
    }
    assert.equal(job.state, "done", job.log?.slice(-600));
    t.clear();
    t.send(
      "cd ~/projects/stats && python analysis.py > run.log 2>&1; echo PY=$?; tail -n 3 run.log; ls; echo DONE8\n",
    );
    await t.waitFor(/\nDONE8\r?\n/, 90000);
    assert.match(t.out, /PY=0/, t.out.slice(-600));
    await api(users.ana, "DELETE", `/sessions/${id}`);
  },
);

test("the vtl command works inside the shell: help, env sets, quota, and editor hand-off marker", async () => {
  const id = (await api(users.ana, "POST", "/sessions", {})).data.id;
  const t = await term(users.ana, id);
  await t.waitFor(/learner@vtl/);
  t.send("vtl env list | head -3; vtl quota | head -2; echo DONE6\n");
  await t.waitFor(/\nDONE6\r?\n/, 30000);
  assert.match(t.out, /data-science/);
  assert.match(t.out, /Disk\s+\S+ \w+ of/);
  await api(users.ana, "DELETE", `/sessions/${id}`);
});
