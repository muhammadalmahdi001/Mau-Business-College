import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { request as httpRequest } from "node:http";
import type { AddressInfo } from "node:net";
import { boot, makeClock, ADMIN } from "./helpers";
import { loadServerConfig, isValidProxyEntry } from "../../src/backend/runtime/config";
import { clientIp, corsFor, ipMatches, normaliseIp } from "../../src/backend/runtime/http-utils";
import { Registry, routeLabel } from "../../src/backend/runtime/metrics";
import { startLoop } from "../../src/backend/runtime/loop";
import { createHttpServer, gracefulClose } from "../../src/backend/runtime/server";
import { runRetention } from "../../src/backend/runtime/retention";
import { hashPassword } from "../../src/backend/core/crypto";
import { C } from "../../src/backend/runtime/collections";

/* ------------------------------------------------------------------ config */

const good = { POE_SECRET: "Zq8vK2mXr5TnB7wLpD3sYc9HfJ4gUa6EeN1oQ0iV" };
test("config: defaults are sensible and a missing or short secret is the only error", () => {
  const r = loadServerConfig(good);
  assert.deepEqual(r.errors, []);
  assert.equal(r.config.port, 8080);
  assert.equal(r.config.nodeEnv, "development");
  assert.equal(r.config.maxRequestsPerMinute, 600);
  assert.equal(r.config.hsts, false);
  assert.match(loadServerConfig({}).errors[0], /POE_SECRET/);
  assert.match(loadServerConfig({ POE_SECRET: "short" }).errors[0], /at least 32/);
});
test("config: every bad value is reported by name, all at once", () => {
  const r = loadServerConfig({
    ...good,
    PORT: "abc",
    POE_RATE_LIMIT_PER_MINUTE: "5",
    POE_TRUSTED_PROXIES: "10.0.0.0/33,nope",
    POE_CORS_ORIGINS: "https://portal.example/path",
    POE_LOG_LEVEL: "loud",
    POE_ALLOW_DEV_ACTOR: "maybe",
    POE_METRICS_TOKEN: "short",
  });
  const text = r.errors.join("\n");
  for (const k of [
    "PORT",
    "POE_RATE_LIMIT_PER_MINUTE",
    "POE_TRUSTED_PROXIES",
    "POE_CORS_ORIGINS",
    "POE_LOG_LEVEL",
    "POE_ALLOW_DEV_ACTOR",
    "POE_METRICS_TOKEN",
  ])
    assert.match(text, new RegExp(k), k);
  assert.ok(r.errors.length >= 8);
});
test("config: production refuses the dangerous switches and wildcard origins, and wants https", () => {
  const r = loadServerConfig({
    ...good,
    NODE_ENV: "production",
    POE_ALLOW_DEV_ACTOR: "1",
    POE_SEED_DEMO: "1",
    POE_CORS_ORIGINS: "*",
    POE_PUBLIC_URL: "http://poe.example",
  });
  const t = r.errors.join("\n");
  assert.match(t, /DEV_ACTOR.*production/);
  assert.match(t, /SEED_DEMO/);
  assert.match(t, /"\*" is refused/);
  assert.match(t, /PUBLIC_URL must use https/);
  const ok = loadServerConfig({
    ...good,
    NODE_ENV: "production",
    POE_PUBLIC_URL: "https://poe.example",
    POE_CORS_ORIGINS: "https://portal.example",
    POE_TRUSTED_PROXIES: "172.16.0.0/12,::1",
    POE_METRICS_TOKEN: "metrics-token-for-tests-0123456789abcdef",
  });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.config.hsts, true);
  assert.ok(
    loadServerConfig({ ...good, NODE_ENV: "production", POE_SECRET: "a".repeat(40) }).errors.some(
      (e) => /POE_SECRET/.test(e),
    ),
  );
  assert.ok(
    isValidProxyEntry("10.0.0.1") &&
      isValidProxyEntry("10.0.0.0/8") &&
      !isValidProxyEntry("10.0.0.0/8/1") &&
      !isValidProxyEntry("300.1.1.1"),
  );
});

/* ------------------------------------------------------------------ transport helpers */

test("client address: X-Forwarded-For is ignored unless the peer is a trusted proxy, then read from the right", () => {
  assert.equal(clientIp("1.2.3.4", "9.9.9.9", []), "1.2.3.4");
  assert.equal(
    clientIp("1.2.3.4", "9.9.9.9", ["10.0.0.0/8"]),
    "1.2.3.4",
    "untrusted peer cannot choose its address",
  );
  assert.equal(clientIp("::ffff:10.0.0.2", "203.0.113.9", ["10.0.0.0/8"]), "203.0.113.9");
  assert.equal(
    clientIp("10.0.0.2", "6.6.6.6, 203.0.113.9, 10.0.0.3", ["10.0.0.0/8"]),
    "203.0.113.9",
    "a client cannot prepend a fake address",
  );
  assert.equal(clientIp("10.0.0.2", undefined, ["10.0.0.2"]), "10.0.0.2");
  assert.equal(clientIp(undefined, undefined, []), "unknown");
  assert.equal(normaliseIp("::FFFF:1.2.3.4"), "1.2.3.4");
  assert.ok(ipMatches("192.168.5.9", ["192.168.0.0/16"]));
  assert.ok(!ipMatches("192.169.0.1", ["192.168.0.0/16"]));
  assert.ok(ipMatches("1.2.3.4", ["0.0.0.0/0"]));
});
test("CORS: a page served by this server is never refused, even with no origins configured (browsers send Origin on same-origin POSTs)", () => {
  assert.deepEqual(corsFor("https://poe.example.ac.ke", [], "POST", "poe.example.ac.ke"), {
    allowed: true,
    headers: {},
  });
  assert.equal(corsFor("https://evil.example", [], "POST", "poe.example.ac.ke").allowed, false);
  assert.equal(
    corsFor("http://poe.example.ac.ke:8080", [], "POST", "poe.example.ac.ke").allowed,
    false,
    "a different port is a different origin",
  );
  assert.equal(corsFor("not a url", [], "POST", "poe.example.ac.ke").allowed, false);
});
test("CORS: only listed origins get headers; preflight lists methods and headers; no origin means a non-browser caller", () => {
  assert.deepEqual(corsFor(undefined, [], "GET"), { allowed: true, headers: {} });
  assert.equal(corsFor("https://evil.example", ["https://portal.example"], "GET").allowed, false);
  const ok = corsFor("https://portal.example", ["https://portal.example"], "OPTIONS");
  assert.equal(ok.headers["Access-Control-Allow-Origin"], "https://portal.example");
  assert.match(ok.headers["Access-Control-Allow-Headers"], /Authorization/);
  assert.equal(ok.headers.Vary, "Origin");
  assert.ok(!("Access-Control-Allow-Credentials" in ok.headers));
});

/* ------------------------------------------------------------------ metrics */

test("metrics: counters, gauges and histograms render in Prometheus format with escaped labels and a series cap", () => {
  const r = new Registry();
  r.inc("poe_x_total", "x", { path: 'a"b\\c\nd' });
  r.inc("poe_x_total", "x", { path: 'a"b\\c\nd' }, 2);
  r.set("poe_g", "g", 5);
  r.observe("poe_h", "h", 0.03);
  r.observe("poe_h", "h", 3);
  r.pull(() => [{ name: "poe_pulled", help: "p", labels: { k: "v" }, value: 7 }]);
  const t = r.render();
  assert.match(t, /poe_x_total\{path="a\\"b\\\\c\\nd"\} 3/);
  assert.match(t, /# TYPE poe_h histogram/);
  assert.match(t, /poe_h_bucket\{le="0.05"\} 1/);
  assert.match(t, /poe_h_bucket\{le="\+Inf"\} 2/);
  assert.match(t, /poe_h_count 2/);
  assert.match(t, /poe_pulled\{k="v"\} 7/);
  assert.match(t, /poe_g 5/);
  for (let i = 0; i < 600; i++) r.inc("poe_many", "m", { id: String(i) });
  assert.ok(r.dropped >= 100);
  assert.match(r.render(), /poe_metrics_series_dropped_total [1-9]/);
});
test("metric route labels collapse ids so the number of series stays small", () => {
  assert.equal(routeLabel("/api/poe/v1/evidence/E123"), "/v1/evidence/:id");
  assert.equal(
    routeLabel("/api/poe/v1/review/portfolios/P12/return"),
    "/v1/review/portfolios/:id/return",
  );
  assert.equal(routeLabel("/api/poe/services/POE-ADM-009"), "/api/poe/services/:id");
  assert.equal(routeLabel("/api/poe/v1/settings/sampling_rule:default"), "/v1/settings/:id");
  assert.equal(
    routeLabel("/api/poe/v1/settings/versions/sampling_rule%3Adefault%401/approve"),
    "/v1/settings/versions/:id/approve",
  );
  assert.equal(
    routeLabel("/api/poe/v1/settings/starter/sampling_rule"),
    "/v1/settings/starter/sampling_rule",
  );
  assert.equal(routeLabel("/api/poe/v1/%E0%A4%A"), "/v1/%E0%A4%A");
  assert.equal(routeLabel("/api/poe/files/" + "a".repeat(64)), "/api/poe/files/:id");
});

/* ------------------------------------------------------------------ loop */

test("the loop never runs two passes at once, records failures, and stop waits for the pass in flight", async () => {
  let running = 0;
  let max = 0;
  let n = 0;
  const loop = startLoop(
    async () => {
      running++;
      max = Math.max(max, running);
      n++;
      await new Promise((r) => setTimeout(r, 60));
      running--;
      if (n === 2) throw new Error("boom");
    },
    { intervalMs: 10 },
  );
  await new Promise((r) => setTimeout(r, 300));
  const st = loop.stats();
  assert.equal(max, 1);
  assert.ok(st.skippedOverlaps > 0);
  assert.ok(st.passes >= 2 && st.failures === 1 && /boom/.test(st.lastError!));
  const finished = await loop.stop(1000);
  assert.equal(finished, true);
  assert.equal(running, 0);
  const after = loop.stats().passes;
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(loop.stats().passes, after, "stopped for good");
  const slow = startLoop(() => new Promise((r) => setTimeout(r, 500)), { intervalMs: 10 });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(await slow.stop(30), false, "reports when the pass did not finish in time");
});

/* ------------------------------------------------------------------ event bus and retention */

test("event bus: since and lastSeq do not scan the history, gaps are skipped, and prune never passes a slow subscriber", async () => {
  const app = await boot();
  const bus = app.rt.bus as any;
  const base = bus.lastSeq();
  for (let i = 0; i < 30; i++) bus.publish("test.event", { i });
  assert.equal(bus.lastSeq(), base + 30);
  const reads: number[] = [];
  const realList = app.store.list.bind(app.store);
  (app.store as any).list = (...a: any[]) => {
    reads.push(1);
    return (realList as any)(...a);
  };
  bus.since(base + 25, 100);
  bus.lastSeq();
  (app.store as any).list = realList;
  assert.equal(reads.length, 0, "no collection scans");
  assert.deepEqual(
    bus.since(base + 27, 100).map((e: any) => e.data.i),
    [27, 28, 29],
  );
  assert.equal(bus.since(base, 5).length, 5);
  app.store.delete("bus.events", String(base + 10).padStart(12, "0"));
  assert.equal(
    bus
      .since(base + 8, 4)
      .map((e: any) => e.seq)
      .join(),
    [base + 9, base + 11, base + 12, base + 13].join(),
    "a missing sequence number is skipped",
  );
  let seen = 0;
  bus.subscribe("slow", "test.*", () => {
    seen++;
  });
  const mark = bus.lastSeq();
  bus.publish("test.event", { late: 1 });
  assert.equal(bus.prune(mark + 5), 0, "the slow subscriber has consumed nothing");
  await bus.drain();
  assert.equal(seen, 1);
  const removed = bus.prune(mark + 5);
  assert.ok(removed > 20);
  assert.equal(bus.floor(), mark + 1);
  assert.deepEqual(
    bus.since(0, 1000).map((e: any) => e.seq),
    [],
  );
});

test("retention removes old finished jobs with their keys, keeps queued and recent ones, trims logs, and is safe to run twice", async () => {
  const clk = makeClock();
  const app = await boot({ clock: clk.clock });
  const q = app.rt.queue as any;
  const old = q.enqueue({ type: "service:POE-OPS-016", input: { probe: "ready" }, key: "k-old" });
  q.claim("w");
  q.complete(old.id, {});
  const dead = q.enqueue({ type: "service:X", input: {}, key: "k-dead", maxAttempts: 1 });
  q.claim("w");
  q.fail(dead.id, { message: "x", transient: false });
  clk.advance(5 * 86_400_000);
  const fresh = q.enqueue({ type: "service:POE-OPS-016", input: {}, key: "k-new" });
  const doneRecent = q.enqueue({ type: "service:POE-OPS-016", input: {}, key: "k-recent" });
  q.claim("w");
  q.complete(q.claim("w") ? doneRecent.id : doneRecent.id, {});
  for (let i = 0; i < 2500; i++)
    app.store.put("integration.calls", `c${i}`, {
      at: new Date(clk.clock().getTime() + i).toISOString(),
    });
  const r1 = app.retention({
    eventDays: 30,
    doneJobDays: 3,
    deadJobDays: 60,
    integrationCalls: 2000,
    webhookDeliveryDays: 30,
  });
  assert.equal(r1.jobsRemoved, 1);
  assert.equal(r1.jobKeysRemoved, 1);
  assert.equal(r1.callsRemoved, 500);
  assert.equal(q.get(old.id), null);
  assert.equal(app.store.get("queue.keys", "k-old"), null);
  assert.ok(q.get(dead.id), "dead jobs are kept for investigation");
  assert.ok(q.get(fresh.id), "queued work is never removed");
  const r2 = app.retention();
  assert.equal(r2.jobsRemoved + r2.callsRemoved, 0);
  clk.advance(70 * 86_400_000);
  assert.equal(app.retention().jobsRemoved >= 1, true);
  assert.equal(q.get(dead.id), null);
});

test("retention keeps recent events and removes only events older than the window that every subscriber has passed", async () => {
  const clk = makeClock();
  const app = await boot({ clock: clk.clock });
  const bus = app.rt.bus as any;
  await app.settle();
  const start = bus.lastSeq();
  for (let i = 0; i < 5; i++) bus.publish("test.old", { i });
  clk.advance(40 * 86_400_000);
  for (let i = 0; i < 3; i++) bus.publish("test.new", { i });
  await app.settle();
  const r = app.retention({
    eventDays: 30,
    doneJobDays: 3,
    deadJobDays: 60,
    integrationCalls: 2000,
    webhookDeliveryDays: 30,
  });
  assert.ok(r.eventsRemoved >= 5);
  assert.ok(bus.since(0, 1000).every((e: any) => e.type !== "test.old"));
  assert.equal(bus.since(0, 1000).filter((e: any) => e.type === "test.new").length, 3);
  assert.ok(bus.floor() > start);
});

/* ------------------------------------------------------------------ HTTP server */

async function serve(
  extra: Parameters<typeof createHttpServer>[1] = {},
  boots: Parameters<typeof boot>[0] = {},
) {
  const app = await boot(boots);
  const dir = mkdtempSync(join(tmpdir(), "poe-static-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>PoE</title>".padEnd(2000, " "));
  writeFileSync(join(dir, "assets", "app-ab12cd.js"), "console.log(1);\n".repeat(400));
  writeFileSync(join(dir, "..", "poe-outside-secret.txt"), "outside");
  const lines: string[] = [];
  const server = createHttpServer(app, {
    staticDir: join(dir, "assets", ".."),
    log: (l) => lines.push(l),
    ...extra,
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    app,
    server,
    base,
    lines,
    dir,
    close: async () => {
      await gracefulClose(server, 200);
      app.close();
    },
  };
}
/** A GET with the path sent exactly as written (fetch would tidy `/../` away before it reached the server). */
function rawGet(base: string, path: string): Promise<string> {
  return new Promise((ok, bad) => {
    const u = new URL(base);
    const req = httpRequest({ host: u.hostname, port: u.port, path, method: "GET" }, (res) => {
      const parts: Buffer[] = [];
      res.on("data", (c) => parts.push(c));
      res.on("end", () => ok(Buffer.concat(parts).toString("utf8")));
    });
    req.on("error", bad);
    req.end();
  });
}
function rawGetBytes(base: string, path: string, headers: Record<string, string>): Promise<Buffer> {
  return new Promise((ok, bad) => {
    const u = new URL(base);
    const req = httpRequest(
      { host: u.hostname, port: u.port, path, method: "GET", headers },
      (res) => {
        const parts: Buffer[] = [];
        res.on("data", (c) => parts.push(c));
        res.on("end", () => ok(Buffer.concat(parts)));
      },
    );
    req.on("error", bad);
    req.end();
  });
}
const dev = (id: string, roles: string) => ({ "x-poe-dev-actor": `${id}:${roles}` });

test("server: every response has a request id and security headers; a caller-supplied id is kept only if safe", async () => {
  const s = await serve({ hsts: true });
  try {
    const r = await fetch(s.base + "/healthz");
    assert.equal(r.status, 200);
    const rid = r.headers.get("x-request-id")!;
    assert.match(rid, /^[A-Za-z0-9_-]{8,}$/);
    assert.equal(r.headers.get("x-content-type-options"), "nosniff");
    assert.match(r.headers.get("strict-transport-security")!, /max-age/);
    assert.equal(r.headers.get("x-frame-options"), "DENY");
    assert.equal(
      (
        await fetch(s.base + "/healthz", { headers: { "x-request-id": "trace-abc12345" } })
      ).headers.get("x-request-id"),
      "trace-abc12345",
    );
    assert.notEqual(
      (
        await fetch(s.base + "/healthz", { headers: { "x-request-id": "bad id<script>" } })
      ).headers.get("x-request-id"),
      "bad id<script>",
    );
    const nf = await fetch(s.base + "/api/poe/nothing");
    assert.equal(nf.status, 401);
    assert.equal(nf.headers.get("www-authenticate"), "Bearer");
  } finally {
    await s.close();
  }
});

test("server: a spoofed X-Forwarded-For cannot dodge the rate limit unless the peer is a trusted proxy", async () => {
  const s = await serve({ maxRequestsPerMinute: 10 });
  try {
    let blocked = 0;
    for (let i = 0; i < 25; i++) {
      const r = await fetch(s.base + "/api/poe/v1/public/brand", {
        headers: { "x-forwarded-for": `9.9.9.${i}` },
      });
      if (r.status === 429) {
        blocked++;
        assert.ok(r.headers.get("retry-after"));
      }
    }
    assert.ok(blocked >= 10, `blocked ${blocked}`);
  } finally {
    await s.close();
  }
  const t = await serve({ maxRequestsPerMinute: 10, trustedProxies: ["127.0.0.1"] });
  try {
    let blocked = 0;
    for (let i = 0; i < 25; i++) {
      const r = await fetch(t.base + "/api/poe/v1/public/brand", {
        headers: { "x-forwarded-for": `9.9.9.${i}` },
      });
      if (r.status === 429) blocked++;
    }
    assert.equal(blocked, 0, "distinct real clients behind a trusted proxy have their own budgets");
  } finally {
    await t.close();
  }
});

test("server: sign-in attempts are throttled per address and per user, and the throttled caller is told to wait", async () => {
  const s = await serve({ loginAttemptsPerMinute: 4 });
  try {
    s.app.store.put(C.users, "bob", {
      username: "bob",
      roles: ["student"],
      passwordHash: hashPassword("a-long-password-1"),
      mfa: null,
      createdAt: new Date().toISOString(),
    });
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) {
      const r = await fetch(s.base + "/api/poe/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: "bob", password: "wrong" + i }),
      });
      codes.push(r.status);
      if (r.status === 429) assert.equal(r.headers.get("retry-after"), "30");
    }
    assert.deepEqual(codes.slice(0, 4), [401, 401, 401, 401]);
    assert.ok(codes.slice(4).every((c) => c === 429));
    assert.match(s.app.metrics.render(), /poe_login_throttled_total\{by="ip"\}/);
  } finally {
    await s.close();
  }
});

test("server: an oversized body gets a real 413 answer (the old server cut the connection), malformed JSON a 400", async () => {
  const s = await serve({ maxJsonBytes: 2048 });
  try {
    const big = await fetch(s.base + "/api/poe/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "x".repeat(5000), password: "y" }),
    });
    assert.equal(big.status, 413);
    assert.equal((await big.json()).error, "PAYLOAD_TOO_LARGE");
    const chunked = await fetch(s.base + "/api/poe/auth/login", {
      method: "POST",
      body: new Blob(['{"username":"' + "z".repeat(4000) + '"}']).stream(),
      duplex: "half",
    } as any);
    assert.equal(chunked.status, 413);
    const bad = await fetch(s.base + "/api/poe/auth/login", { method: "POST", body: "{not json" });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error, "BAD_JSON");
  } finally {
    await s.close();
  }
});

test("server: CORS lets the portal origin through, refuses others, answers preflight, and never reflects an unlisted origin", async () => {
  const s = await serve({ corsOrigins: ["https://portal.example"] });
  try {
    const pre = await fetch(s.base + "/api/poe/v1/session", {
      method: "OPTIONS",
      headers: { origin: "https://portal.example", "access-control-request-method": "GET" },
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get("access-control-allow-origin"), "https://portal.example");
    assert.match(pre.headers.get("access-control-allow-headers")!, /Authorization/);
    const same = await fetch(s.base + "/api/poe/v1/public/brand", { headers: { origin: s.base } });
    assert.equal(same.status, 200, "same-origin requests carry Origin and are allowed");
    const bad = await fetch(s.base + "/api/poe/v1/public/brand", {
      headers: { origin: "https://evil.example" },
    });
    assert.equal(bad.status, 403);
    assert.equal(bad.headers.get("access-control-allow-origin"), null);
    assert.equal(
      (
        await fetch(s.base + "/api/poe/v1/public/brand", {
          method: "OPTIONS",
          headers: { origin: "https://evil.example" },
        })
      ).status,
      403,
    );
    const ok = await fetch(s.base + "/api/poe/v1/public/brand", {
      headers: { origin: "https://portal.example" },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("access-control-allow-origin"), "https://portal.example");
    assert.equal(
      (await fetch(s.base + "/api/poe/v1/public/brand")).status,
      200,
      "non-browser callers have no origin",
    );
  } finally {
    await s.close();
  }
});

test("server: a machine key authenticates API calls; revoking it stops it at once; a bad key is a 401", async () => {
  const s = await serve();
  try {
    const { key, info } = s.app.apiKeys.create(ADMIN, {
      name: "Portal",
      roles: ["programme_coordinator"],
    });
    const call = (k: string) =>
      fetch(s.base + "/api/poe/v1/session", { headers: { authorization: `Bearer ${k}` } });
    const ok = await call(key);
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).user.id, "svc:portal");
    assert.equal((await call(key.slice(0, -2) + "zz")).status, 401);
    s.app.apiKeys.revoke(ADMIN, info.id);
    assert.equal((await call(key)).status, 401);
  } finally {
    await s.close();
  }
});

test("server: /metrics is hidden from outsiders, open to localhost without a token, and needs the token when one is set", async () => {
  const s = await serve();
  try {
    await fetch(s.base + "/healthz");
    const local = await fetch(s.base + "/metrics");
    assert.equal(local.status, 200);
    const t = await local.text();
    assert.match(t, /poe_http_requests_total\{method="GET",route="\/healthz",status="2xx"\} 1/);
    assert.match(t, /poe_jobs\{state="queued"\}/);
    assert.match(t, /poe_process_uptime_seconds/);
    assert.match(t, /poe_http_request_duration_seconds_bucket/);
    assert.equal(
      (await fetch(s.base + "/metrics", { headers: { "x-forwarded-for": "8.8.8.8" } })).status,
      404,
      "a proxied request is not local",
    );
  } finally {
    await s.close();
  }
  const k = await serve({ metricsToken: "m".repeat(30) });
  try {
    assert.equal((await fetch(k.base + "/metrics")).status, 404);
    assert.equal(
      (await fetch(k.base + "/metrics", { headers: { authorization: "Bearer " + "m".repeat(30) } }))
        .status,
      200,
    );
    assert.equal(
      (await fetch(k.base + "/metrics", { headers: { authorization: "Bearer wrong" } })).status,
      404,
    );
  } finally {
    await k.close();
  }
});

test("server: static files are cached by content, compressed once, revalidated with ETag, and cannot escape the folder", async () => {
  const s = await serve();
  try {
    const js = await fetch(s.base + "/assets/app-ab12cd.js", {
      headers: { "accept-encoding": "gzip" },
    });
    assert.equal(js.status, 200);
    assert.match(js.headers.get("cache-control")!, /immutable/);
    assert.equal(js.headers.get("content-encoding"), "gzip");
    const etag = js.headers.get("etag")!;
    assert.match(await js.text(), /console\.log/);
    assert.equal(
      (await fetch(s.base + "/assets/app-ab12cd.js", { headers: { "if-none-match": etag } }))
        .status,
      304,
    );
    const raw = await fetch(s.base + "/assets/app-ab12cd.js", {
      headers: { "accept-encoding": "identity" },
    });
    assert.equal(raw.headers.get("content-encoding"), null);
    assert.equal((await raw.text()).length, "console.log(1);\n".length * 400);
    const html = await fetch(s.base + "/");
    assert.equal(html.headers.get("cache-control"), "no-cache");
    assert.match(html.headers.get("content-security-policy")!, /frame-ancestors 'none'/);
    const route = await fetch(s.base + "/portfolio/E1");
    assert.equal(route.status, 200);
    assert.match(await route.text(), /<title>PoE/);
    for (const p of [
      "/../poe-outside-secret.txt",
      "/%2e%2e/poe-outside-secret.txt",
      "/assets/../../poe-outside-secret.txt",
      "/%00",
      "/..%2fpoe-outside-secret.txt",
    ]) {
      const body = await rawGet(s.base, p);
      assert.ok(!body.includes("outside"), `${p} must not read outside the folder`);
    }
    assert.equal((await fetch(s.base + "/assets/missing.js")).status, 404);
    assert.equal((await fetch(s.base + "/", { method: "POST" })).status, 405);
    const comp = await rawGetBytes(s.base, "/assets/app-ab12cd.js", { "accept-encoding": "gzip" });
    assert.ok(comp.length < 400, `compressed to ${comp.length} bytes`);
    assert.equal(gunzipSync(comp).length, "console.log(1);\n".length * 400);
  } finally {
    await s.close();
  }
});

test("server: event streams are capped per person and in total, and freed when the client leaves", async () => {
  const s = await serve({ maxSseStreamsPerActor: 2, maxSseStreams: 3 });
  try {
    const open = async (who_: string) => {
      const ac = new AbortController();
      const r = await fetch(s.base + "/api/poe/events", {
        headers: { accept: "text/event-stream", ...dev(who_, "trainer") },
        signal: ac.signal,
      });
      return { r, ac };
    };
    const a1 = await open("t1");
    const a2 = await open("t1");
    const a3 = await open("t1");
    assert.equal(a1.r.status, 200);
    assert.equal(a2.r.status, 200);
    assert.equal(a3.r.status, 429);
    assert.equal((await a3.r.json()).error, "TOO_MANY_STREAMS");
    const b1 = await open("t2");
    assert.equal(b1.r.status, 200);
    const c1 = await open("t3");
    assert.equal(c1.r.status, 429, "total cap of 3");
    a1.ac.abort();
    await new Promise((r) => setTimeout(r, 100));
    const again = await open("t1");
    assert.equal(again.r.status, 200);
    for (const x of [a2, b1, again]) x.ac.abort();
  } finally {
    await s.close();
  }
});

test("server: unexpected errors never leak details, are audited with the request id, and the server keeps serving", async () => {
  const s = await serve();
  try {
    (s.app.gateway as any) = async () => {
      throw new Error("secret database path /var/lib/x");
    };
    const r = await fetch(s.base + "/api/poe/services", {
      method: "POST",
      body: "{}",
      headers: dev("u1", "system_admin"),
    });
    assert.equal(r.status, 500);
    const body = await r.json();
    assert.equal(body.error, "INTERNAL");
    assert.ok(!JSON.stringify(body).includes("secret database"));
    assert.equal(body.requestId, r.headers.get("x-request-id"));
    assert.equal((await fetch(s.base + "/healthz")).status, 200);
    assert.ok(
      s.lines.some(
        (l) =>
          /"level":"error"/.test(l) &&
          !/secret database path/.test(l.replace(/"message":"[^"]*"/, "")),
      ),
    );
  } finally {
    await s.close();
  }
});

test("server: graceful close lets the request in flight finish and then closes open streams", async () => {
  const s = await serve();
  const ac = new AbortController();
  const stream = await fetch(s.base + "/api/poe/events", {
    headers: { accept: "text/event-stream", ...dev("t9", "trainer") },
    signal: ac.signal,
  });
  assert.equal(stream.status, 200);
  const t0 = Date.now();
  await gracefulClose(s.server, 150);
  assert.ok(Date.now() - t0 < 2000);
  await assert.rejects(() => fetch(s.base + "/healthz"));
  s.app.close();
  void ac;
});

test("server: structured access logs carry the request id and route but not tokens or long ids", async () => {
  const s = await serve();
  try {
    await fetch(s.base + "/api/poe/v1/evidence/E1", {
      headers: { ...dev("u", "student"), authorization: "Bearer secret-token-value" },
    });
    await fetch(s.base + "/api/poe/files/" + "a".repeat(64));
    const joined = s.lines.join("\n");
    assert.ok(!joined.includes("secret-token-value"));
    assert.ok(!joined.includes("a".repeat(64)));
    const row = JSON.parse(s.lines[0]);
    assert.equal(row.msg, "request");
    assert.ok(row.rid && row.ms >= 0 && row.status === 401 && row.method === "GET");
  } finally {
    await s.close();
  }
});
