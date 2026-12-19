import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import * as r from "../src/lib/a39-perf-rules.ts";
import {
  probeUrl,
  sampleProcess,
  eventLoopLagMs,
  diskCapacity,
} from "../src/lib/a39-runtime-probes.ts";
import {
  guard,
  guardedFetch,
  configure,
  snapshot,
  reset,
  onTransition,
  CircuitOpenError,
} from "../src/lib/circuit-breaker-core.ts";

const d = (s: string) => new Date(s);
const now = d("2027-03-01T12:00:00Z");

test("PERF003 schema parsing and index advice", () => {
  const ms = r.parseSchemaModels(
    `model Order {\n  id String @id @default(cuid())\n  userId String\n  status String\n  email String @unique\n  createdAt DateTime @default(now())\n  @@index([userId, status])\n  @@unique([createdAt, email])\n}\nmodel Plain {\n  id String @id\n  note String\n}`,
  );
  assert.equal(ms.length, 2);
  const o = ms[0];
  assert.deepEqual(o.fields, ["id", "userId", "status", "email", "createdAt"]);
  assert.equal(r.isIndexed(o, "id"), true);
  assert.equal(r.isIndexed(o, "userId"), true);
  assert.equal(r.isIndexed(o, "status"), false);
  assert.equal(r.isIndexed(o, "email"), true);
  assert.equal(r.isIndexed(o, "createdAt"), true);
  assert.deepEqual(r.unindexedCandidates(o), ["status"]);
  assert.deepEqual(r.indexAdvice(o, ["status", "status", "nope"]), ["status"]);
  assert.deepEqual(
    r
      .worstModels([
        { model: "A", ms: 600 },
        { model: "B", ms: 900 },
        { model: "A", ms: 700 },
      ])
      .map((x) => [x.model, x.slowQueries, x.maxMs]),
    [
      ["A", 2, 700],
      ["B", 1, 900],
    ],
  );
});

test("PERF003 real schema file parses", async () => {
  const fs = await import("node:fs");
  const text = fs.readFileSync(new URL("../prisma/schema.prisma", import.meta.url), "utf8");
  const ms = r.parseSchemaModels(text);
  assert.ok(ms.length > 600);
  const br = ms.find((m) => m.name === "BackupRun")!;
  assert.ok(br.fields.includes("kind"));
  assert.equal(r.isIndexed(br, "startedAt"), true);
  assert.equal(r.isIndexed(br, "kind"), true);
});

test("PERF004 pool", () => {
  assert.deepEqual(r.parsePoolParams("postgres://u:p@h/db?connection_limit=10&pool_timeout=20"), {
    connectionLimit: 10,
    poolTimeoutS: 20,
  });
  assert.deepEqual(r.parsePoolParams("not a url"), { connectionLimit: null, poolTimeoutS: null });
  assert.match(
    r.poolProblems({
      connectionLimit: null,
      poolTimeoutS: null,
      instances: 1,
      maxConnections: 100,
    })[0],
    /not set/,
  );
  assert.equal(
    r.poolProblems({ connectionLimit: 10, poolTimeoutS: 20, instances: 2, maxConnections: 100 })
      .length,
    0,
  );
  assert.match(
    r.poolProblems({ connectionLimit: 30, poolTimeoutS: 20, instances: 4, maxConnections: 100 })[0],
    /80%/,
  );
  assert.match(
    r
      .poolProblems({ connectionLimit: 1, poolTimeoutS: 2, instances: 1, maxConnections: 100 })
      .join(" "),
    /serialise/,
  );
});

test("PERF005/033 cache rules", () => {
  assert.equal(r.cachePolicyProblem({ tag: "policies", ttlSeconds: 60 }), null);
  assert.equal(r.cachePolicyProblem({ tag: "policies", ttlSeconds: 0 }), null);
  assert.match(r.cachePolicyProblem({ tag: "p", ttlSeconds: 60 })!, /Tag/);
  assert.match(r.cachePolicyProblem({ tag: "policies", ttlSeconds: 99999 })!, /Time to live/);
  assert.equal(r.versionedKey("flags", 3), "flags@v3");
  assert.equal(r.staleVerdict({ a: 1 }, { a: 1 }), "fresh");
  assert.equal(r.staleVerdict({ a: 1 }, { a: 2 }), "stale");
  assert.equal(r.staleVerdict(undefined, null), "fresh");
  assert.match(r.invalidationProblem({ tag: "x", reason: "because" })!, /tag/);
  assert.match(r.invalidationProblem({ tag: "flags", reason: "no" })!, /why/);
});

test("PERF006 asset headers", () => {
  assert.equal(
    r.assetHeaderProblems("https://s/assets/index-AbCdEf12.js", {
      "cache-control": "public, max-age=31536000, immutable",
      "content-encoding": "gzip",
    }).length,
    0,
  );
  assert.equal(
    r.assetHeaderProblems("https://s/assets/index-AbCdEf12.js", {
      "cache-control": "max-age=60",
      "content-encoding": "gzip",
    }).length,
    2,
  );
  assert.match(
    r.assetHeaderProblems("https://s/", { "cache-control": "max-age=3600" })[0],
    /revalidate/,
  );
  assert.equal(r.assetHeaderProblems("https://s/", { "cache-control": "no-cache" }).length, 0);
  assert.match(r.assetHeaderProblems("https://s/app.css", {})[0], /compress/);
});

test("PERF008 chunks", () => {
  assert.equal(
    r.uploadProblem({ fileName: "a.mp4", totalBytes: 10_000_000, chunkBytes: 1_048_576 }),
    null,
  );
  assert.match(
    r.uploadProblem({ fileName: "a.mp4", totalBytes: 600 * 1048576, chunkBytes: 1_048_576 })!,
    /at most/,
  );
  assert.match(r.uploadProblem({ fileName: "a.mp4", totalBytes: 10, chunkBytes: 100 })!, /Chunks/);
  assert.match(r.uploadProblem({ fileName: "", totalBytes: 10, chunkBytes: 65536 })!, /file name/);
  assert.equal(r.chunkCount(10, 4), 3);
  assert.equal(r.chunkSizeAt(10, 4, 2), 2);
  assert.equal(r.chunkSizeAt(10, 4, 3), 0);
  assert.equal(r.chunkSizeAt(8, 4, 1), 4);
  assert.deepEqual(r.missingChunks(10, 4, [0, 2]), [1]);
  assert.deepEqual(r.missingChunks(10, 4, [0, 1, 2]), []);
});

test("PERF013 role limits", () => {
  assert.equal(r.effectiveLimit(100, "TRAINER", { TRAINER: 200 }), 200);
  assert.equal(r.effectiveLimit(100, "STUDENT", { TRAINER: 200 }), 100);
  assert.equal(r.effectiveLimit(100, undefined, {}), 100);
  assert.equal(r.effectiveLimit(1, "X", { X: 10 }), 1);
  assert.match(r.roleLimitProblem({ role: "T", multiplierPct: 100 })!, /role/);
  assert.match(r.roleLimitProblem({ role: "TRAINER", multiplierPct: 5 })!, /10%/);
  assert.equal(r.roleLimitProblem({ role: "TRAINER", multiplierPct: 200 }), null);
});

test("PERF019/020/035 capacity maths", () => {
  const day = (n: number, gb: number) => ({
    at: new Date(d("2027-01-01T00:00:00Z").getTime() + n * 86_400_000),
    usedBytes: gb * 1e9,
  });
  const snaps = [day(0, 10), day(10, 11), day(20, 12), day(30, 13)];
  assert.equal(r.daysUntilFull(snaps, 20e9), 70);
  assert.equal(r.daysUntilFull([day(0, 10), day(10, 9), day(20, 8)], 20e9), null);
  assert.equal(r.daysUntilFull([day(0, 10), day(1, 11)], 20e9), null);
  assert.equal(r.daysUntilFull([day(0, 5), day(1, 5), day(2, 5)], 20e9), null);
  assert.equal(r.usagePct(50, 200), 25);
  assert.equal(r.usagePct(5, 0), 0);
  assert.equal(r.capacityLevel(96, null), "critical");
  assert.equal(r.capacityLevel(50, 10), "critical");
  assert.equal(r.capacityLevel(82, null), "warning");
  assert.equal(r.capacityLevel(40, 45), "warning");
  assert.equal(r.capacityLevel(40, 400), "ok");
  assert.match(r.snapshotProblem({ kind: "x", usedBytes: 1, totalBytes: 2 })!, /Kind/);
  assert.equal(r.snapshotProblem({ kind: "db", usedBytes: 1, totalBytes: 2 }), null);
});

test("PERF021/022/026 alert rules", () => {
  const ok = {
    name: "Slow API",
    kind: "latency_p95",
    threshold: 800,
    windowMinutes: 15,
    severity: "warning",
    cooldownMinutes: 60,
  };
  assert.equal(r.alertRuleProblem(ok), null);
  assert.match(r.alertRuleProblem({ ...ok, kind: "cpu" })!, /Kind/);
  assert.match(r.alertRuleProblem({ ...ok, threshold: 0 })!, /threshold/);
  assert.match(r.alertRuleProblem({ ...ok, cooldownMinutes: 1 })!, /Cooldown/);
  const rule = { lastFiredAt: null as Date | null, cooldownMinutes: 60, enabled: true };
  assert.equal(r.shouldFire(true, rule, now), true);
  assert.equal(r.shouldFire(false, rule, now), false);
  assert.equal(r.shouldFire(true, { ...rule, enabled: false }, now), false);
  assert.equal(r.shouldFire(true, { ...rule, lastFiredAt: d("2027-03-01T11:30:00Z") }, now), false);
  assert.equal(r.shouldFire(true, { ...rule, lastFiredAt: d("2027-03-01T10:30:00Z") }, now), true);
  assert.equal(r.errorRatePct(200, 10), 5);
  assert.equal(r.errorRatePct(0, 0), 0);
  assert.equal(r.rateBreached(10, 10, 5), false);
  assert.equal(r.rateBreached(100, 6, 5), true);
  assert.equal(r.rateBreached(100, 4, 5), false);
});

test("PERF023 uptime and outages", () => {
  const p = (min: number, ok: boolean) => ({
    ok,
    at: new Date(now.getTime() + min * 60_000),
    latencyMs: 10,
  });
  const probes = [p(0, true), p(5, false), p(10, false), p(15, true), p(20, false), p(25, true)];
  assert.equal(r.uptimePct(probes), 50);
  assert.equal(r.uptimePct([]), null);
  const o = r.outages(probes);
  assert.equal(o.length, 1);
  assert.equal(o[0].failures, 2);
  assert.equal(r.outages([p(0, false), p(5, false), p(6, false)]).length, 1);
  assert.equal(r.probeTargetProblem("https://a.b/health"), null);
  assert.match(r.probeTargetProblem("ftp://a")!, /http/);
  assert.match(r.probeTargetProblem("nope")!, /valid/);
});

test("PERF025/026 backlog and resources", () => {
  assert.equal(r.backlogLevel(0, null), "ok");
  assert.equal(r.backlogLevel(5, 3), "ok");
  assert.equal(r.backlogLevel(60, 3), "warning");
  assert.equal(r.backlogLevel(5, 45), "warning");
  assert.equal(r.backlogLevel(250, 3), "critical");
  assert.equal(r.backlogLevel(5, 150), "critical");
  assert.equal(
    r.resourceLevel({
      heapUsedMb: 100,
      heapLimitMb: 1000,
      rssMb: 300,
      eventLoopLagMs: 5,
      diskUsedPct: 40,
    }).level,
    "ok",
  );
  assert.equal(
    r.resourceLevel({
      heapUsedMb: 800,
      heapLimitMb: 1000,
      rssMb: 300,
      eventLoopLagMs: 5,
      diskUsedPct: 40,
    }).level,
    "warning",
  );
  const c = r.resourceLevel({
    heapUsedMb: 950,
    heapLimitMb: 1000,
    rssMb: 300,
    eventLoopLagMs: 600,
    diskUsedPct: 96,
  });
  assert.equal(c.level, "critical");
  assert.equal(c.reasons.length, 3);
});

test("PERF027 degradation", () => {
  assert.equal(r.pathClass("/api/auth/login"), "essential");
  assert.equal(r.pathClass("/api/ai/chat"), "optional");
  assert.equal(r.pathClass("/api/courses"), "standard");
  assert.equal(r.pathClass("/api/authority"), "standard");
  assert.equal(r.degradeDecision("normal", "GET", "/api/ai/chat").shed, false);
  assert.equal(r.degradeDecision("degraded", "GET", "/api/ai/chat").shed, true);
  assert.equal(r.degradeDecision("degraded", "GET", "/api/courses").shed, false);
  assert.equal(r.degradeDecision("essential_only", "GET", "/api/courses").shed, true);
  assert.equal(r.degradeDecision("essential_only", "POST", "/api/submissions/x").shed, false);
  assert.equal(r.degradeDecision("essential_only", "POST", "/api/auth/login").shed, false);
  const m = { eventLoopLagMs: 10, heapPct: 40, inFlight: 5, backlog: "ok" as const };
  assert.equal(r.autoLevel(m), "normal");
  assert.equal(r.autoLevel({ ...m, eventLoopLagMs: 350 }), "degraded");
  assert.equal(r.autoLevel({ ...m, backlog: "critical" }), "degraded");
  assert.equal(r.autoLevel({ ...m, heapPct: 97 }), "essential_only");
  assert.equal(r.autoLevel({ ...m, inFlight: 450 }), "essential_only");
});

test("PERF029 circuit rules", () => {
  const cfg = { threshold: 3, cooldownMs: 10_000 };
  let c = r.newCircuit();
  c = r.circuitFailure(c, cfg, 0);
  c = r.circuitFailure(c, cfg, 1);
  assert.equal(c.state, "closed");
  c = r.circuitFailure(c, cfg, 2);
  assert.equal(c.state, "open");
  assert.equal(r.circuitAllows(c, cfg, 5000).allow, false);
  const g = r.circuitAllows(c, cfg, 12_002);
  assert.equal(g.allow, true);
  assert.equal(g.circuit.state, "half_open");
  assert.equal(r.circuitFailure(g.circuit, cfg, 12_003).state, "open");
  assert.equal(r.circuitSuccess(g.circuit).state, "closed");
  assert.match(r.circuitCfgProblem({ threshold: 1, cooldownMs: 10_000 })!, /failures/);
  assert.match(r.circuitCfgProblem({ threshold: 3, cooldownMs: 100 })!, /Cooldown/);
});

test("PERF029 circuit-breaker runtime really trips and recovers", async () => {
  const events: string[] = [];
  onTransition((n, f, t) => events.push(`${n}:${f}>${t}`));
  configure("t1", { threshold: 3, cooldownMs: 5_000 });
  let t = 1_000;
  const clock = () => t;
  const bad = async () => {
    throw new Error("boom");
  };
  for (let i = 0; i < 3; i++) await assert.rejects(guard("t1", bad, clock), /boom/);
  await assert.rejects(
    guard("t1", async () => "never", clock),
    CircuitOpenError,
  );
  assert.equal(snapshot().find((s) => s.name === "t1")!.state, "open");
  t += 5_001;
  assert.equal(await guard("t1", async () => "ok", clock), "ok");
  assert.equal(snapshot().find((s) => s.name === "t1")!.state, "closed");
  assert.deepEqual(events, ["t1:closed>open", "t1:open>half_open", "t1:half_open>closed"]);
  configure("t2", { threshold: 2, cooldownMs: 5_000 });
  const f = guardedFetch("t2", (async () => new Response("x", { status: 503 })) as typeof fetch);
  await assert.rejects(f("http://x"), /HTTP 503/);
  await assert.rejects(f("http://x"), /HTTP 503/);
  await assert.rejects(f("http://x"), CircuitOpenError);
  assert.equal(reset("t2"), true);
  assert.equal(reset("never-seen"), false);
  assert.throws(() => configure("t3", { threshold: 1, cooldownMs: 10_000 }), /failures/);
  onTransition(null);
});

test("PERF037 SLO maths", () => {
  assert.equal(
    r.sloProblem({ name: "Uptime", kind: "availability", target: 99.5, windowDays: 30 }),
    null,
  );
  assert.match(
    r.sloProblem({ name: "Uptime", kind: "availability", target: 50, windowDays: 30 })!,
    /Availability/,
  );
  assert.match(
    r.sloProblem({ name: "Errors", kind: "error_rate", target: 0, windowDays: 30 })!,
    /Error-rate/,
  );
  assert.match(
    r.sloProblem({ name: "Speed", kind: "latency_p95", target: 5, windowDays: 30 })!,
    /Latency/,
  );
  assert.deepEqual(r.sloStatus("availability", 99.5, 99.9), { met: true, budgetRemainingPct: 80 });
  assert.deepEqual(r.sloStatus("availability", 99.5, 99.0), { met: false, budgetRemainingPct: 0 });
  assert.deepEqual(r.sloStatus("latency_p95", 1000, 400), { met: true, budgetRemainingPct: 60 });
  assert.deepEqual(r.sloStatus("error_rate", 1, 1.5), { met: false, budgetRemainingPct: 0 });
  assert.deepEqual(r.sloStatus("error_rate", 1, null), { met: null, budgetRemainingPct: null });
});

test("PERF040 test runs", () => {
  const t = {
    name: "Login storm",
    scenario: "200 users sign in over 60 seconds",
    durationSec: 60,
    concurrency: 200,
    requests: 12_000,
    errors: 60,
    p50: 120,
    p95: 800,
    p99: 1500,
  };
  assert.equal(r.testRunProblem(t), null);
  assert.match(r.testRunProblem({ ...t, p95: 100 })!, /Percentiles/);
  assert.match(r.testRunProblem({ ...t, errors: 20_000 })!, /Errors/);
  assert.match(r.testRunProblem({ ...t, name: "x" })!, /Name/);
  assert.equal(r.testVerdict(t, { maxErrorPct: 1, maxP95Ms: 1000 }).passed, true);
  const bad = r.testVerdict(
    { requests: 1000, errors: 50, p95: 2000 },
    { maxErrorPct: 1, maxP95Ms: 1000 },
  );
  assert.equal(bad.passed, false);
  assert.equal(bad.reasons.length, 2);
  const cmp = r.compareRuns(
    { p95: 500, requests: 6000, durationSec: 60, errors: 0 },
    { p95: 700, requests: 6000, durationSec: 60, errors: 30 },
  );
  assert.equal(cmp.p95ChangePct, 40);
  assert.equal(cmp.regression, true);
  assert.equal(cmp.errorRateChangePts, 0.5);
  assert.equal(
    r.compareRuns(
      { p95: 500, requests: 6000, durationSec: 60, errors: 0 },
      { p95: 510, requests: 6300, durationSec: 60, errors: 0 },
    ).regression,
    false,
  );
});

test("PERF023 probe really talks to a server", async () => {
  const srv = http.createServer((req, res) => {
    if (req.url === "/ok") {
      res.writeHead(200);
      res.end("up");
    } else if (req.url === "/down") {
      res.writeHead(500);
      res.end();
    } else {
      /* hang */
    }
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  try {
    const up = await probeUrl(base + "/ok");
    assert.equal(up.ok, true);
    assert.equal(up.statusCode, 200);
    const down = await probeUrl(base + "/down");
    assert.equal(down.ok, false);
    assert.equal(down.statusCode, 500);
    const slow = await probeUrl(base + "/hang", 150);
    assert.equal(slow.ok, false);
    assert.equal(slow.error, "Timed out");
    const dead = await probeUrl("http://127.0.0.1:1/x", 500);
    assert.equal(dead.ok, false);
    assert.ok(dead.error);
  } finally {
    srv.closeAllConnections?.();
    srv.close();
  }
});

test("PERF026/020 process sampler and disk read real values", async () => {
  const s = await sampleProcess();
  assert.ok(s.heapUsedMb > 0);
  assert.ok(s.heapLimitMb > s.heapUsedMb);
  assert.ok(s.rssMb > 0);
  assert.ok(s.eventLoopLagMs >= 0 && s.eventLoopLagMs < 1000);
  assert.ok(s.diskUsedPct === null || (s.diskUsedPct >= 0 && s.diskUsedPct <= 100));
  assert.ok((await eventLoopLagMs()) >= 0);
  const disk = diskCapacity(process.cwd());
  assert.ok(
    disk && disk.totalBytes > 0 && disk.freeBytes >= 0 && disk.freeBytes <= disk.totalBytes,
  );
  assert.equal(diskCapacity("/definitely/not/here"), null);
});
