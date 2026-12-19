// A40 PERF016 — endurance testing: the 4-hour soak plan, and `analyseMemory` which fits a line through the process memory samples taken during the soak and says whether it is stable, worth watching or leaking.
import { ENDURANCE_PLAN, memoryGrowth } from "./a40-perf-rules.js";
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
  return describe(ENDURANCE_PLAN);
};
export const script = (actor: Actor, baseUrl?: string) => {
  allow(actor);
  return scripts(ENDURANCE_PLAN, baseUrl);
};
export function analyseMemory(actor: Actor, samples: { minute: number; rssMb: number }[]) {
  allow(actor);
  const r = memoryGrowth(samples);
  return r.ok ? r : fail(400, r.reason);
}
export const recordResult = (actor: Actor, r: RunInput) => record(actor, ENDURANCE_PLAN, r);
