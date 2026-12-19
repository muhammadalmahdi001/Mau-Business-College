#!/usr/bin/env node
// A46 TST004 — end-to-end journey runner. Usage: BASE_URL=... TOKENS='{"STUDENT":"...","TRAINER":"..."}' VARS='{"assessmentId":"..."}' node scripts/tst/run-journeys.mjs
import fs from "node:fs";
const BASE = (process.env.BASE_URL || "").replace(/\/+$/, "");
if (!BASE) {
  console.error("Set BASE_URL.");
  process.exit(2);
}
const tokens = JSON.parse(process.env.TOKENS || "{}"),
  vars = JSON.parse(process.env.VARS || "{}");
const journeys = JSON.parse(
  fs.readFileSync(new URL("../../e2e/journeys.json", import.meta.url), "utf8"),
);
let tests = 0,
  failed = 0;
const failures = [];
const sub = (s) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
const pick = (o, p) => p.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
for (const j of journeys)
  for (const [i, s] of j.steps.entries()) {
    tests++;
    const t = performance.now();
    try {
      const r = await fetch(BASE + sub(s.path), {
        method: s.method,
        headers: {
          "Content-Type": "application/json",
          ...(tokens[s.as] ? { Authorization: `Bearer ${tokens[s.as]}` } : {}),
        },
        body: s.body ? sub(JSON.stringify(s.body)) : undefined,
        signal: AbortSignal.timeout(15000),
      });
      const body = await r.json().catch(() => ({}));
      for (const [k, p] of Object.entries(s.save || {})) {
        const v = pick(body, p);
        if (v != null) vars[k] = String(v);
        if (k === "token") tokens[s.as] = String(v);
      }
      if (!s.expect.includes(r.status)) {
        failed++;
        failures.push({
          name: `${j.id} step ${i + 1} ${s.method} ${s.path}`,
          message: `status ${r.status}, wanted ${s.expect.join("/")}`,
        });
      }
    } catch (e) {
      failed++;
      failures.push({ name: `${j.id} step ${i + 1}`, message: String(e.message).slice(0, 200) });
    }
    void t;
  }
console.log(JSON.stringify({ tests, passed: tests - failed, failed, skipped: 0, failures }));
process.exit(failed ? 1 : 0);
