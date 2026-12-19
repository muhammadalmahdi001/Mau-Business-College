#!/usr/bin/env node
// A46 TST027/TST028 — load generator. Usage: BASE_URL=https://staging.example node scripts/tst/load.mjs --mode load|exam --users 200 --seconds 60 --token-file tokens.json --assessment ID
// tokens.json is a list of login tokens for throwaway test accounts. Prints a JSON report; POST it to /api/registry-tst46/packs/TST027/runs (or TST028) to record it.
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const BASE = (process.env.BASE_URL || "").replace(/\/+$/, "");
if (!BASE) {
  console.error("Set BASE_URL to the test server (never production).");
  process.exit(2);
}
if (
  /\/\/(www\.)?(measur|oivbdt)[^/]*\.(ac\.ke|co\.ke|com)/i.test(BASE) &&
  !process.env.I_KNOW_THIS_IS_A_TEST_SERVER
) {
  console.error(
    "This looks like a production address. Set I_KNOW_THIS_IS_A_TEST_SERVER=1 if it is a test server.",
  );
  process.exit(2);
}
const mode = arg("mode", "load"),
  users = Number(arg("users", 200)),
  seconds = Number(arg("seconds", 60)),
  assessment = arg("assessment", "");
const tokens = JSON.parse(
  await (await import("node:fs/promises")).readFile(arg("token-file", "tokens.json"), "utf8"),
);
const lat = [];
let errors = 0;
const end = Date.now() + seconds * 1000;
const hit = async (token, method, path, body) => {
  const t = performance.now();
  try {
    const r = await fetch(BASE + path, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    await r.text();
    if (r.status >= 500 || r.status === 429) errors++;
    else lat.push(performance.now() - t);
  } catch {
    errors++;
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = async (i) => {
  const tk = tokens[i % tokens.length];
  await sleep(Math.random() * 3000);
  while (Date.now() < end) {
    await hit(tk, "GET", "/api/auth/me");
    await hit(tk, "GET", "/api/courses");
    await hit(tk, "GET", "/api/notifications");
    await sleep(500 + Math.random() * 1500);
  }
};
const exam = async (i) => {
  const tk = tokens[i % tokens.length];
  await sleep(Math.random() * 60000 * Math.min(1, seconds / 120));
  await hit(tk, "POST", "/api/exams/sessions/start", { assessmentId: assessment });
  while (Date.now() < end - 2000) {
    await hit(tk, "GET", `/api/exams/sessions/${assessment}`);
    await sleep(30000 * Math.min(1, seconds / 120));
  }
};
await Promise.all(Array.from({ length: users }, (_, i) => (mode === "exam" ? exam(i) : load(i))));
const s = [...lat].sort((a, b) => a - b);
const p = (q) =>
  s.length ? Math.round(s[Math.min(s.length - 1, Math.ceil((q / 100) * s.length) - 1)]) : 0;
console.log(
  JSON.stringify({
    users,
    durationSec: seconds,
    requests: s.length + errors,
    errors,
    p50: p(50),
    p95: p(95),
    p99: p(99),
    rps: Math.round(((s.length + errors) / seconds) * 10) / 10,
  }),
);
