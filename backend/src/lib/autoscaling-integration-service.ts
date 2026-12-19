// A40 PERF034 — autoscaling integration. Validates the scaling policy (minimum 2 instances, CPU target, cooldowns) and generates a Kubernetes HorizontalPodAutoscaler manifest for it. Black: needs a real orchestrator.
import {
  autoscaleHpa,
  autoscaleProblem,
  type AutoscaleOpts,
  type Finding,
} from "./a40-perf-rules.js";
import { fail } from "./a35-kit.js";
import { history, mustAdmin, store, type Actor } from "./infra-readiness-kit.js";
export function generate(actor: Actor, o: AutoscaleOpts, now = new Date()) {
  mustAdmin(actor);
  const bad = autoscaleProblem(o);
  if (bad) return fail(400, bad);
  const f: Finding[] = [
    { level: "ok", text: `Scale ${o.min}–${o.max} instances at ${o.targetCpuPct}% CPU.` },
  ];
  if ((o.scaleDownCooldownSec ?? 600) < 300)
    f.push({ level: "warn", text: "A scale-down window under 5 minutes causes flapping." });
  return store(actor, "PERF034", f, autoscaleHpa(o), now);
}
export const runs = (actor: { role: string }) => history(actor, "PERF034");
