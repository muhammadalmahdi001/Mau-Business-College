// A39 PERF040 — performance test reports. A load-test tool (k6, autocannon, JMeter…) posts its summary — duration, simulated users, requests, errors, p50/p95/p99 — and recordRun() judges it against the limits (error rate and p95), stores it, and compares it with the previous run of the same test so a regression (p95 up over 20% or throughput down over 20%) is named. report() renders the history with a CSV and stores it as a PerfReport.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { compareRuns, testRunProblem, testVerdict, toCsv } from "./a39-perf-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"],
  READ = [...ADMINS, "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
type Run = {
  name: string;
  scenario: string;
  durationSec: number;
  concurrency: number;
  requests: number;
  errors: number;
  p50: number;
  p95: number;
  p99: number;
};
export async function recordRun(
  actor: { id: string; role: string },
  t: Run,
  limits = { maxErrorPct: 1, maxP95Ms: 1000 },
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const bad = testRunProblem(t);
  if (bad) return fail(400, bad);
  const v = testVerdict(t, limits),
    prev = await prisma.perfTestRun.findFirst({
      where: { name: t.name.trim() },
      orderBy: { ranAt: "desc" },
    });
  const row = await prisma.perfTestRun.create({
    data: {
      ...t,
      name: t.name.trim(),
      passed: v.passed,
      reasons: v.reasons as never,
      ranBy: actor.id,
      ranAt: now,
    },
  });
  await audit(actor.id, "PERF_TEST_RECORDED", "PerfTestRun", row.id, { passed: v.passed });
  return {
    id: row.id,
    passed: v.passed,
    errorPct: v.errorPct,
    reasons: v.reasons,
    versusPrevious: prev ? compareRuns(prev, t) : null,
  };
}
export async function history(actor: { role: string }, name?: string) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.perfTestRun.findMany({
    where: name ? { name } : {},
    orderBy: { ranAt: "desc" },
    take: 100,
  });
  return rows.map((r, i) => {
    const older = rows.slice(i + 1).find((x) => x.name === r.name);
    return {
      ...r,
      throughputRps: Math.round((r.requests / r.durationSec) * 10) / 10,
      versusPrevious: older ? compareRuns(older, r) : null,
    };
  });
}
export async function report(actor: { id: string; role: string }, name: string, now = new Date()) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.perfTestRun.findMany({
    where: { name },
    orderBy: { ranAt: "asc" },
    take: 200,
  });
  if (!rows.length) return fail(404, "No runs recorded for that test.");
  const csv = toCsv(
    ["ran_at", "users", "requests", "errors", "p50_ms", "p95_ms", "p99_ms", "rps", "passed"],
    rows.map((r) => [
      r.ranAt.toISOString(),
      r.concurrency,
      r.requests,
      r.errors,
      r.p50,
      r.p95,
      r.p99,
      Math.round((r.requests / r.durationSec) * 10) / 10,
      r.passed,
    ]),
  );
  const last = rows[rows.length - 1],
    first = rows[0],
    payload = {
      name,
      runs: rows.length,
      passed: rows.filter((r) => r.passed).length,
      latest: { p95: last.p95, requests: last.requests, passed: last.passed },
      trend: rows.length > 1 ? compareRuns(first, last) : null,
      generatedAt: now.toISOString(),
    };
  const row = await prisma.perfReport.create({
    data: {
      kind: "performance_test",
      title: `Performance test: ${name}`,
      payload: payload as never,
      csv,
      createdById: actor.id,
    },
  });
  await audit(actor.id, "PERF_REPORT_GENERATED", "PerfReport", row.id, {
    kind: "performance_test",
  });
  return { id: row.id, ...payload, csv };
}
