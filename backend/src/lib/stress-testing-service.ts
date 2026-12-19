// A40 PERF015 — stress testing: step the users up until the system stops meeting its limits. Besides the script, `analyse` takes per-step results and names the capacity (the last step that held) and what broke first.
import { STRESS_PLAN, breakingPoint, type StageResult } from "./a40-perf-rules.js";
import {
  allow,
  describe,
  record,
  scripts,
  type Actor,
  type RunInput,
} from "./perf-scenario-kit.js";
import { fail } from "./a35-kit.js";
export const plan = (actor: Actor) => {
  allow(actor);
  return describe(STRESS_PLAN);
};
export const script = (actor: Actor, baseUrl?: string) => {
  allow(actor);
  return scripts(STRESS_PLAN, baseUrl);
};
export function analyse(actor: Actor, steps: StageResult[]) {
  allow(actor);
  if (steps.length < 2) return fail(400, "Give the result of at least two steps.");
  return breakingPoint(steps, STRESS_PLAN.thresholds);
}
export const recordResult = (actor: Actor, r: RunInput) => record(actor, STRESS_PLAN, r);
