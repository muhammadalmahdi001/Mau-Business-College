// A40 PERF032 — multi-instance session handling. Audits what would break if two instances serve the same learner: sessions are JWT (nothing stored per instance), JWT_SECRET must match, and the server's own source is scanned for module-level in-memory stores (rate limits, caches) that are per instance. Findings are stored; runs against the real source, so it is testable here.
import { sessionAudit, type Finding } from "./a40-perf-rules.js";
import { history, mustAdmin, scanLocalState, store, type Actor } from "./infra-readiness-kit.js";
export function audit(
  actor: Actor,
  env: Record<string, string | undefined> = process.env,
  hits: number = scanLocalState(),
  now = new Date(),
) {
  mustAdmin(actor);
  const a = sessionAudit(env, hits);
  const findings: Finding[] = [
    ...a.findings,
    { level: "ok", text: `${hits} module-level in-memory store(s) found in the server source.` },
  ];
  return store(actor, "PERF032", findings, undefined, now);
}
export const runs = (actor: { role: string }) => history(actor, "PERF032");
