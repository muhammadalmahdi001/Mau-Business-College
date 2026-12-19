// A40 PERF031 — horizontal scaling validation. Takes load-test results measured at different instance counts and checks throughput grows near-linearly (efficiency ≥ 70% against one instance); a failure names the likely shared bottleneck. Black: needs several real instances under test.
import { scalingEfficiency, type Finding, type ScalePoint } from "./a40-perf-rules.js";
import { fail } from "./a35-kit.js";
import { history, mustAdmin, store, type Actor } from "./infra-readiness-kit.js";
export function validate(actor: Actor, points: ScalePoint[], now = new Date()) {
  mustAdmin(actor);
  if (points.some((p) => !(p.instances >= 1) || !(p.rps > 0) || !(p.p95 > 0)))
    return fail(400, "Each point needs instances, requests per second and p95 above zero.");
  const r = scalingEfficiency(points);
  if (!("rows" in r)) return fail(400, r.reason);
  const findings: Finding[] = [
    { level: r.ok ? "ok" : "fail", text: r.reason },
    ...(r.rows ?? []).map(
      (x): Finding => ({
        level: x.efficiencyPct >= 70 ? "ok" : "warn",
        text: `${x.instances} instance(s): ${x.rps}/s, p95 ${x.p95} ms, ${x.efficiencyPct}% efficient.`,
      }),
    ),
  ];
  return store(actor, "PERF031", findings, undefined, now);
}
export const runs = (actor: { role: string }) => history(actor, "PERF031");
