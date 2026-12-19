// A40 PERF014 — load testing: the "normal term-time day" plan (ramp to expected concurrency and hold), its k6 / autocannon scripts, and recording the result.
import { LOAD_PLAN } from "./a40-perf-rules.js";
import {
  allow,
  describe,
  record,
  recordK6,
  scripts,
  type Actor,
  type RunInput,
} from "./perf-scenario-kit.js";
export const plan = (actor: Actor) => {
  allow(actor);
  return describe(LOAD_PLAN);
};
export const script = (actor: Actor, baseUrl?: string) => {
  allow(actor);
  return scripts(LOAD_PLAN, baseUrl);
};
export const recordResult = (actor: Actor, r: RunInput) => record(actor, LOAD_PLAN, r);
export const recordSummary = (actor: Actor, s: Parameters<typeof recordK6>[2]) =>
  recordK6(actor, LOAD_PLAN, s);
