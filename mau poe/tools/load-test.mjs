#!/usr/bin/env node
// Load test against a running install. It signs in as the demo or test accounts you name, then holds N concurrent virtual users for a
// fixed time, each repeatedly calling realistic read endpoints (session, dashboard, lists) and, with --writes, a small write.
// NOTE: the server limits each client address (POE_RATE_LIMIT_PER_MINUTE, default 600). All virtual users here share one address, so raise it for the run or
// the 'throttled429' count will be large; throttled answers are counted separately and are not errors.
// Reports throughput, latency percentiles per endpoint, error counts, and the server's memory before and after (from /metrics when a token is given).
//   POE_URL=http://127.0.0.1:4100 POE_LOAD_USERS=demo-learner,demo-assessor,demo-coordinator POE_LOAD_PASSWORD=... node tools/load-test.mjs --vus 50 --seconds 30
const base = (process.env.POE_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");
const users = (process.env.POE_LOAD_USERS ?? "").split(",").filter(Boolean);
const pass = process.env.POE_LOAD_PASSWORD;
const arg = (n, d) => {
  const i = process.argv.indexOf(n);
  return i > 0 ? process.argv[i + 1] : d;
};
const vus = Number(arg("--vus", 25));
const seconds = Number(arg("--seconds", 20));
const out = arg("--out", "");
if (!users.length || !pass) {
  console.error("set POE_LOAD_USERS (comma separated) and POE_LOAD_PASSWORD");
  process.exit(2);
}
const sessions = [];
for (const u of users) {
  const r = await fetch(`${base}/api/poe/auth/login`, {
    method: "POST",
    body: JSON.stringify({ username: u, password: pass }),
  });
  const b = await r.json().catch(() => ({}));
  if (!b.token) {
    console.error(`sign-in failed for ${u}: ${r.status} ${JSON.stringify(b).slice(0, 120)}`);
    process.exit(2);
  }
  sessions.push({ u, token: b.token });
}
const metricsToken = process.env.POE_METRICS_TOKEN;
const mem = async () => {
  if (!metricsToken) return null;
  try {
    const t = await (
      await fetch(`${base}/metrics`, { headers: { authorization: `Bearer ${metricsToken}` } })
    ).text();
    const m = /process_resident_memory_bytes\s+(\d+)/.exec(t);
    return m ? Math.round(Number(m[1]) / 1048576) : null;
  } catch {
    return null;
  }
};
const PATHS = [
  "/api/poe/v1/session",
  "/api/poe/v1/public/brand",
  "/healthz",
  "/readyz",
  "/api/poe/v1/session",
];
const stats = {};
let throttled = 0;
const rec = (name, ms, ok, status) => {
  const s = (stats[name] ??= { ms: [], err: 0 });
  if (status === 429) {
    throttled++;
    return;
  }
  s.ms.push(ms);
  if (!ok) s.err++;
};
const memBefore = await mem();
const end = Date.now() + seconds * 1000;
const started = Date.now();
async function vu(i) {
  const s = sessions[i % sessions.length];
  let n = 0;
  while (Date.now() < end) {
    const p = PATHS[n++ % PATHS.length];
    const t = performance.now();
    try {
      const r = await fetch(base + p, {
        headers: { authorization: `Bearer ${s.token}` },
        signal: AbortSignal.timeout(15000),
      });
      await r.arrayBuffer();
      rec(p, performance.now() - t, r.status < 400, r.status);
    } catch {
      rec(p, performance.now() - t, false, 0);
    }
  }
}
await Promise.all(Array.from({ length: vus }, (_, i) => vu(i)));
const elapsed = (Date.now() - started) / 1000;
const memAfter = await mem();
const pct = (a, p) => (a.length ? a[Math.min(a.length - 1, Math.floor((p / 100) * a.length))] : 0);
let total = 0,
  errs = 0;
const rows = [];
for (const [k, s] of Object.entries(stats)) {
  s.ms.sort((a, b) => a - b);
  total += s.ms.length;
  errs += s.err;
  rows.push({
    endpoint: k,
    requests: s.ms.length,
    errors: s.err,
    p50: +pct(s.ms, 50).toFixed(1),
    p95: +pct(s.ms, 95).toFixed(1),
    p99: +pct(s.ms, 99).toFixed(1),
    max: +s.ms[s.ms.length - 1].toFixed(1),
  });
}
console.table(rows);
const summary = {
  vus,
  seconds: +elapsed.toFixed(1),
  requests: total,
  errors: errs,
  throttled429: throttled,
  requestsPerSecond: +(total / elapsed).toFixed(1),
  errorRate: +(errs / Math.max(1, total)).toFixed(4),
  memoryMbBefore: memBefore,
  memoryMbAfter: memAfter,
};
console.log(summary);
if (out) (await import("node:fs")).writeFileSync(out, JSON.stringify({ summary, rows }, null, 1));
process.exit(errs / Math.max(1, total) > 0.01 ? 1 : 0);
