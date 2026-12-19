// A40 PERF014–018 — shared mechanics for the test-plan services: describe a plan, generate its k6 script or autocannon command, and record a finished run through performance-test-report-service (A39 PERF040) so every plan reports the same way. Each plan has its own service; nothing generic here.
import { fail } from "./a35-kit.js";
import {
  autocannonCommand,
  k6Script,
  planDurationSec,
  planPeakUsers,
  planProblem,
  resultFromK6Summary,
  type Plan,
} from "./a40-perf-rules.js";
import { recordRun } from "./performance-test-report-service.js";
export const STAFF = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "PRINCIPAL", "AUDITOR"];
export const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export type Actor = { id: string; role: string };
export const describe = (p: Plan) => {
  const bad = planProblem(p);
  if (bad) return fail(500, `Plan is invalid: ${bad}`);
  return {
    key: p.key,
    title: p.title,
    description: p.description,
    stages: p.stages,
    durationSec: planDurationSec(p),
    peakUsers: planPeakUsers(p),
    thresholds: p.thresholds,
    requests: p.steps.map((s) => ({
      name: s.name,
      method: s.method,
      path: s.path,
      weight: s.weight,
    })),
    notes: p.notes,
  };
};
export const scripts = (p: Plan, baseUrl?: string) => ({
  k6: k6Script(p, baseUrl),
  autocannon: autocannonCommand(p, baseUrl),
  filename: `${p.key}.k6.js`,
});
export type RunInput = {
  requests: number;
  errors: number;
  p50: number;
  p95: number;
  p99: number;
  durationSec?: number;
  concurrency?: number;
};
export const record = (actor: Actor, p: Plan, r: RunInput) =>
  recordRun(
    actor,
    {
      name: p.key,
      scenario: p.title,
      durationSec: r.durationSec ?? planDurationSec(p),
      concurrency: r.concurrency ?? planPeakUsers(p),
      requests: r.requests,
      errors: r.errors,
      p50: r.p50,
      p95: r.p95,
      p99: r.p99,
    },
    { maxErrorPct: p.thresholds.errorPct, maxP95Ms: p.thresholds.p95Ms },
  );
export const recordK6 = (
  actor: Actor,
  p: Plan,
  summary: Parameters<typeof resultFromK6Summary>[0],
) => {
  const r = resultFromK6Summary(summary, p);
  return recordRun(actor, r, { maxErrorPct: p.thresholds.errorPct, maxP95Ms: p.thresholds.p95Ms });
};
export const allow = (actor: { role: string }) =>
  STAFF.includes(actor.role) ? true : fail(403, "Not allowed.");
