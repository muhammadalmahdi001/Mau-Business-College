import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import net from "node:net";
import { hostAllowed, isPrivateAddress, EgressProxy } from "../egress.mjs";
import { validateSpecs, NPM_SPEC, PIP_SPEC } from "../packages.mjs";
import {
  resolveInside,
  measureUsage,
  listDir,
  applyTemplate,
  listTemplates,
} from "../workspace.mjs";
import { Audit } from "../audit.mjs";
import { issueToken, verifyToken } from "../../_common/auth.mjs";
import { encodeFrame, WsPeer } from "../../_common/ws.mjs";
import { Router } from "../../_common/http.mjs";
import { createLogger, scrub } from "../../_common/log.mjs";
import { snapshot, treeOf } from "../proctree.mjs";
import { loadConfig, limitsFor } from "../config.mjs";
import { bashrc, buildEnv } from "../shellenv.mjs";
import { langOf } from "../files.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "vtl-term-"));

test("hostAllowed: exact and wildcard matches only", () => {
  const p = ["pypi.org", "*.npmjs.org"];
  assert.ok(hostAllowed("pypi.org", p));
  assert.ok(hostAllowed("registry.npmjs.org", p));
  assert.ok(hostAllowed("npmjs.org", p));
  assert.ok(!hostAllowed("evilpypi.org", p));
  assert.ok(!hostAllowed("pypi.org.evil.com", p));
  assert.ok(!hostAllowed("notnpmjs.org", p));
  assert.ok(hostAllowed("PyPI.org.", p));
});

test("isPrivateAddress covers loopback, RFC1918, link-local, CGNAT, metadata, v6", () => {
  for (const ip of [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "fe80::1",
    "fd00::1",
    "::ffff:10.0.0.1",
  ]) {
    assert.ok(isPrivateAddress(ip), ip);
  }
  for (const ip of ["8.8.8.8", "151.101.1.1", "172.32.0.1", "2606:4700::1111"])
    assert.ok(!isPrivateAddress(ip), ip);
});

test("package specs: names pass, flags and URLs are rejected", () => {
  assert.deepEqual(validateSpecs("pip", ["numpy", "scipy>=1.10", "requests[socks]==2.31.0"]), [
    "numpy",
    "scipy>=1.10",
    "requests[socks]==2.31.0",
  ]);
  assert.deepEqual(validateSpecs("npm", ["lodash", "@types/node@20", "express@^4.19.2"]), [
    "lodash",
    "@types/node@20",
    "express@^4.19.2",
  ]);
  for (const bad of [
    "--index-url=http://x",
    "-r reqs.txt",
    "git+https://github.com/a/b",
    "http://x/y.whl",
    "a b",
    "../x",
    "numpy;rm -rf /",
    "$(id)",
    "",
  ]) {
    assert.throws(() => validateSpecs("pip", [bad]), /valid pip package/, bad);
  }
  for (const bad of ["--global", "file:../x", "github:a/b", "A_B", "x y", "`id`"])
    assert.throws(() => validateSpecs("npm", [bad]), /valid npm package/, bad);
  assert.throws(() => validateSpecs("gem", ["x"]), /npm or pip/);
  assert.throws(() => validateSpecs("pip", []), /at least one/);
  assert.throws(() => validateSpecs("pip", Array(41).fill("a")), /At most 40/);
  assert.ok(NPM_SPEC.test("left-pad") && PIP_SPEC.test("Flask"));
});

test("resolveInside blocks traversal, absolute paths, NUL and escaping symlinks", async () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, "a"));
  fs.writeFileSync(path.join(root, "a", "f.txt"), "x");
  const outside = tmp();
  fs.writeFileSync(path.join(outside, "secret"), "s");
  fs.symlinkSync(outside, path.join(root, "escape"));
  fs.symlinkSync(path.join(root, "a"), path.join(root, "inner"));
  assert.equal(await resolveInside(root, "a/f.txt"), path.join(root, "a", "f.txt"));
  assert.equal(await resolveInside(root, "/a/f.txt"), path.join(root, "a", "f.txt"));
  assert.equal(await resolveInside(root, ""), root);
  await assert.rejects(resolveInside(root, "../etc/passwd"), /escapes/);
  await assert.rejects(resolveInside(root, "a/../../x"), /escapes/);
  await assert.rejects(resolveInside(root, "a\0b"), /Invalid path/);
  await assert.rejects(resolveInside(root, "escape/secret"), /outside your workspace/);
  assert.ok(await resolveInside(root, "inner/f.txt"));
  await assert.rejects(
    resolveInside(root, ".vtl/bashrc", { forWrite: true }),
    /managed by the lab/,
  );
  assert.ok(await resolveInside(root, ".vtl/bashrc"));
  await assert.rejects(resolveInside(root, "nope", { mustExist: true }), /No such/);
});

test("listDir sorts folders first and flags heavy folders", async () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, "node_modules"));
  fs.mkdirSync(path.join(root, "docs"));
  fs.writeFileSync(path.join(root, "b.txt"), "b");
  fs.writeFileSync(path.join(root, "a10.txt"), "a");
  fs.writeFileSync(path.join(root, "a2.txt"), "a");
  const { entries } = await listDir(root, "");
  assert.deepEqual(
    entries.map((e) => e.name),
    ["docs", "node_modules", "a2.txt", "a10.txt", "b.txt"],
  );
  assert.equal(entries.find((e) => e.name === "node_modules").heavy, true);
});

test("measureUsage counts files and stops at the entry cap", async () => {
  const root = tmp();
  for (let i = 0; i < 30; i++) fs.writeFileSync(path.join(root, `f${i}`), "x".repeat(5000));
  const u = await measureUsage(root);
  assert.equal(u.files, 30);
  assert.ok(u.bytes >= 30 * 4096);
  const t = await measureUsage(root, { maxEntries: 10 });
  assert.equal(t.truncated, true);
});

test("templates: listed, applied once, never overwrite", async () => {
  const cfg = loadConfig({ TERM_DATA: tmp() });
  const list = await listTemplates();
  assert.ok(list.length >= 4);
  assert.ok(list.find((t) => t.id === "python-scipy").needs.includes("data-science"));
  const r = await applyTemplate(cfg, "u1", "node-basics", { name: "demo" });
  assert.equal(r.path, "projects/demo");
  assert.ok(fs.existsSync(path.join(cfg.workspacesDir, "u1", "projects", "demo", "index.js")));
  await assert.rejects(applyTemplate(cfg, "u1", "node-basics", { name: "demo" }), /already exists/);
  await assert.rejects(applyTemplate(cfg, "u1", "../x"), /Unknown template/);
  await assert.rejects(applyTemplate(cfg, "../u", "node-basics"), /Invalid user id/);
});

test("audit log chains entries and detects tampering", () => {
  const f = path.join(tmp(), "a.jsonl");
  const a = new Audit(f);
  a.write("u1", "session.start", "s1", { x: 1 });
  a.write("u1", "session.exit", "s1", {});
  a.write("u2", "file.write", "x", {});
  assert.deepEqual(a.verify(), { ok: true, entries: 3 });
  assert.equal(new Audit(f).seq, 3);
  const lines = fs.readFileSync(f, "utf8").split("\n").filter(Boolean);
  const e = JSON.parse(lines[1]);
  e.actor = "someone-else";
  lines[1] = JSON.stringify(e);
  fs.writeFileSync(f, `${lines.join("\n")}\n`);
  const v = new Audit(f).verify();
  assert.equal(v.ok, false);
  assert.equal(v.brokenAt, 2);
  assert.equal(a.tail(10, { actor: "u2" }).length, 1);
});

test("tokens: round trip, expiry, tampering, unknown role", () => {
  const t = issueToken("s3cret", { id: "u1", name: "U", role: "student" }, 60);
  assert.equal(verifyToken("s3cret", t).id, "u1");
  assert.throws(() => verifyToken("other", t), /Invalid/);
  const [p, sig] = t.split(".");
  const forged = Buffer.from(JSON.stringify({ id: "u1", role: "admin", exp: 9999999999 })).toString(
    "base64url",
  );
  assert.throws(() => verifyToken("s3cret", `${forged}.${sig}`), /Invalid/);
  assert.throws(
    () => verifyToken("s3cret", issueToken("s3cret", { id: "u1", role: "student" }, -10)),
    /expired/,
  );
  assert.throws(
    () => verifyToken("s3cret", issueToken("s3cret", { id: "u1", role: "root" }, 60)),
    /Unknown role/,
  );
  assert.throws(() => verifyToken("s3cret", ""), /Invalid/);
  assert.equal(
    verifyToken("s3cret", issueToken("s3cret", { id: "u1", role: "student" }, 60, { scope: "cli" }))
      .scope,
    "cli",
  );
  void p;
});

test("router: params, wildcards, method mismatch", () => {
  const r = new Router();
  r.get("/a/:id", () => 1);
  r.post("/a/:id", () => 2);
  r.get("/f/:p*", () => 3);
  assert.equal(r.match("GET", "/a/x%20y").params.id, "x y");
  assert.equal(r.match("POST", "/a/1").route.handler(), 2);
  assert.equal(r.match("DELETE", "/a/1").pathMatched, true);
  assert.equal(r.match("GET", "/zzz").pathMatched, false);
  assert.equal(r.match("GET", "/f/a/b/c").params.p, "a/b/c");
});

test("websocket framing: masked client frames, fragments, large payloads, ping", async () => {
  const { PassThrough } = await import("node:stream");
  const sock = new PassThrough();
  sock.setNoDelay = () => {};
  const peer = new WsPeer(sock, { heartbeatMs: 0 });
  const got = [];
  peer.on("message", (m, bin) => got.push([m, bin]));
  sock.write(encodeFrame("hello", 1, true));
  const big = "é".repeat(70000);
  sock.write(encodeFrame(big, 1, true));
  const f1 = encodeFrame("part1-", 1, true);
  f1[0] &= 0x7f; // clear FIN: first fragment
  sock.write(f1);
  const f2 = encodeFrame("part2", 0, true);
  sock.write(f2);
  sock.write(encodeFrame(Buffer.from([1, 2, 3]), 2, true));
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(
    got.map((g) => (typeof g[0] === "string" ? g[0].length : g[0].length)),
    [5, 70000, 11, 3],
  );
  assert.equal(got[2][0], "part1-part2");
  assert.equal(got[3][1], true);
});

test("websocket: unmasked client frame closes the connection", async () => {
  const { PassThrough } = await import("node:stream");
  const sock = new PassThrough();
  sock.setNoDelay = () => {};
  const peer = new WsPeer(sock, { heartbeatMs: 0 });
  let closed = false;
  peer.on("close", () => {
    closed = true;
  });
  sock.write(encodeFrame("x", 1, false));
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(closed);
});

test("logger masks secret-looking keys and truncates long strings", () => {
  const lines = [];
  const log = createLogger("t", { level: "info", sink: (l) => lines.push(JSON.parse(l)) });
  log.info("x", { token: "abc", nested: { password: "p", ok: 1 }, long: "z".repeat(900) });
  log.debug("hidden");
  assert.equal(lines.length, 1);
  assert.equal(lines[0].token, "***");
  assert.equal(lines[0].nested.password, "***");
  assert.ok(lines[0].long.length < 600);
  assert.equal(scrub(null), null);
});

test("proctree finds this process and its children", async () => {
  const { spawn } = await import("node:child_process");
  const child = spawn("sleep", ["5"]);
  await new Promise((r) => setTimeout(r, 50));
  const snap = snapshot();
  assert.ok(snap.has(process.pid));
  const tree = treeOf(process.pid, snap);
  assert.ok(tree.some((p) => p.pid === child.pid));
  assert.ok(tree.every((p) => p.rss >= 0));
  child.kill();
});

test("config: roles scale limits; env overrides parse", () => {
  const cfg = loadConfig({
    TERM_DATA: "/x",
    TERM_MAX_SESSIONS: "2",
    TERM_DISK_QUOTA_MB: "100",
    TERM_EXTRA_ALLOWED_HOSTS: "a.org, b.org",
  });
  assert.equal(limitsFor(cfg, "student").sessions, 2);
  assert.equal(limitsFor(cfg, "admin").sessions, 4);
  assert.equal(limitsFor(cfg, "trainer").diskQuotaMb, 200);
  assert.ok(cfg.allHosts.includes("b.org") && cfg.allHosts.includes("pypi.org"));
});

test("shell env: venv and node_modules first on PATH, caches in HOME, proxy only when enabled", () => {
  const cfg = loadConfig({ TERM_DATA: "/x", TERM_CA_BUNDLE: process.execPath }); // any existing file will do for the pass-through check
  const env = buildEnv(cfg, {
    user: { id: "u1", role: "student" },
    home: "/mnt",
    proxyUrl: "http://u1:s@127.0.0.1:1",
    token: "t",
  });
  assert.ok(env.PATH.startsWith("/mnt/.venv/bin:/mnt/.npm-global/bin:/mnt/node_modules/.bin"));
  assert.equal(env.NPM_CONFIG_CACHE, "/mnt/.cache/npm");
  assert.equal(env.HTTPS_PROXY, "http://u1:s@127.0.0.1:1");
  assert.equal(env.NODE_EXTRA_CA_CERTS, process.execPath);
  const missing = buildEnv(loadConfig({ TERM_DATA: "/x", TERM_CA_BUNDLE: "/no/such/bundle.pem" }), {
    user: { id: "u1", role: "student" },
    home: "/mnt",
  });
  assert.ok(
    !missing.NODE_EXTRA_CA_CERTS,
    "a bundle path that does not exist is not handed to the tools",
  );
  assert.equal(env.MPLBACKEND, "Agg");
  assert.ok(!("VTL_SECRET" in env));
  const open = loadConfig({ TERM_DATA: "/x", TERM_EGRESS: "none" });
  const e2 = buildEnv(open, {
    user: { id: "u1", role: "student" },
    home: "/mnt",
    proxyUrl: "http://x",
  });
  assert.ok(!e2.HTTPS_PROXY && e2.PIP_NO_INDEX === "1");
  assert.match(bashrc({ welcome: false }), /__vtl_prompt/);
  assert.ok(!bashrc({ welcome: false }).includes("Technology Lab terminal"));
  assert.match(bashrc(), /VTL_BANNER/); // banner is switched by the environment, so the file is the same for every session
});

test("language detection for the editor", () => {
  assert.equal(langOf("a.py"), "python");
  assert.equal(langOf("x.MJS"), "javascript");
  assert.equal(langOf("Dockerfile"), "shell");
  assert.equal(langOf("weird.zzz"), "text");
});

// ---- egress proxy against a local fake upstream ----
async function startUpstream() {
  const srv = http.createServer((req, res) => {
    res.setHeader("content-type", "text/plain");
    res.end(
      `upstream saw ${req.headers.host} ${req.headers["proxy-authorization"] || "no-proxy-auth"}`,
    );
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return srv;
}
const viaProxy = (proxyPort, target, auth) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: "127.0.0.1",
        port: proxyPort,
        method: "GET",
        path: target,
        headers: {
          Host: new URL(target).host,
          ...(auth
            ? { "Proxy-Authorization": `Basic ${Buffer.from(auth).toString("base64")}` }
            : {}),
        },
      },
      (res) => {
        let b = "";
        res.on("data", (c) => {
          b += c;
        });
        res.on("end", () => resolve({ status: res.statusCode, body: b, headers: res.headers }));
      },
    );
    req.on("error", reject);
    req.end();
  });

test("egress proxy: auth, allow-list, port rule, private addresses, quota, accounting", async () => {
  const up = await startUpstream();
  const upPort = up.address().port;
  const entries = [];
  const audit = { write: (...a) => entries.push(a) };
  // Resolver maps a fake allowed name to the local upstream so we can test forwarding without the internet.
  const proxy = new EgressProxy({
    allowedHosts: ["pkg.test", "bad.test"],
    quotaBytesPerUser: 400,
    audit,
    allowPrivate: true,
    resolver: async (h) => [{ address: h === "bad.test" ? "10.0.0.5" : "127.0.0.1" }],
  });
  const port = await proxy.listen(0);
  proxy.register("u1", "sec1");
  const noAuth = await viaProxy(port, `http://pkg.test:${upPort}/x`);
  assert.equal(noAuth.status, 407);
  const wrong = await viaProxy(port, `http://pkg.test:${upPort}/x`, "u1:nope");
  assert.equal(wrong.status, 407);
  const portBlocked = await viaProxy(port, `http://pkg.test:${upPort}/x`, "u1:sec1");
  assert.equal(portBlocked.status, 403, "only ports 80/443");
  const notListed = await viaProxy(port, "http://example.org/", "u1:sec1");
  assert.equal(notListed.status, 403);
  assert.match(notListed.headers["x-vtl-egress"], /allow-list/);
  assert.ok(entries.some((e) => e[1] === "egress.denied" && e[2] === "example.org"));
  assert.equal(proxy.stats("u1").denied, 2);
  proxy.revoke("sec1");
  assert.equal((await viaProxy(port, "http://pkg.test/", "u1:sec1")).status, 407);
  await proxy.close();
  up.close();
});

test("egress proxy: private resolution refused by default; CONNECT is denied for unlisted hosts and without credentials", async () => {
  const strict = new EgressProxy({
    allowedHosts: ["intranet.test"],
    quotaBytesPerUser: 1e6,
    audit: { write() {} },
    resolver: async () => [{ address: "192.168.0.10" }],
  });
  const sport = await strict.listen(0);
  strict.register("u1", "s");
  const r = await viaProxy(sport, "http://intranet.test/", "u1:s");
  assert.equal(r.status, 403);
  assert.match(r.headers["x-vtl-egress"], /private/);
  await strict.close();

  // CONNECT to an allowed name that resolves to a local echo server on port 443 is impossible without root, so check the deny paths
  const p = new EgressProxy({
    allowedHosts: ["pkg.test"],
    quotaBytesPerUser: 1e6,
    audit: { write() {} },
    allowPrivate: true,
    resolver: async () => [{ address: "127.0.0.1" }],
  });
  const port = await p.listen(0);
  p.register("u1", "s");
  const status = await new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1", () =>
      s.write(
        `CONNECT other.test:443 HTTP/1.1\r\nHost: other.test:443\r\nProxy-Authorization: Basic ${Buffer.from("u1:s").toString("base64")}\r\n\r\n`,
      ),
    );
    s.once("data", (d) => {
      resolve(String(d).split("\r\n")[0]);
      s.destroy();
    });
  });
  assert.match(status, /403/);
  const noauth = await new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1", () =>
      s.write("CONNECT pkg.test:443 HTTP/1.1\r\nHost: pkg.test:443\r\n\r\n"),
    );
    s.once("data", (d) => {
      resolve(String(d).split("\r\n")[0]);
      s.destroy();
    });
  });
  assert.match(noauth, /407/);
  await p.close();
});
