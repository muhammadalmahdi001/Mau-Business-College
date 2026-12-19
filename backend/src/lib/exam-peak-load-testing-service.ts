// A40 PERF017 — peak examination-load testing: everyone opens the paper within two minutes and answers are autosaved. `requirements` turns the candidate count into the request rates the system must sustain; the plan uses the real exam start and answer-save endpoints.
import { EXAM_PEAK_PLAN, examRequiredRps } from "./a40-perf-rules.js";
import {
  allow,
  describe,
  record,
  scripts,
  type Actor,
  type RunInput,
} from "./perf-scenario-kit.js";
import { fail } from "./a35-kit.js";
const bad = (n: number) =>
  !Number.isInteger(n) || n < 10 || n > 20_000 ? fail(400, "Candidates: 10 to 20,000.") : null;
export const plan = (actor: Actor, candidates = 500) => {
  allow(actor);
  bad(candidates);
  return describe(EXAM_PEAK_PLAN(candidates));
};
export const requirements = (actor: Actor, candidates: number, saveEverySec = 30) => {
  allow(actor);
  bad(candidates);
  if (saveEverySec < 5 || saveEverySec > 300)
    return fail(400, "Autosave interval: 5 to 300 seconds.");
  return { candidates, saveEverySec, ...examRequiredRps(candidates, saveEverySec) };
};
export const script = (actor: Actor, candidates = 500, baseUrl?: string) => {
  allow(actor);
  bad(candidates);
  return scripts(EXAM_PEAK_PLAN(candidates), baseUrl);
};
export const recordResult = (actor: Actor, candidates: number, r: RunInput) => {
  bad(candidates);
  return record(actor, EXAM_PEAK_PLAN(candidates), r);
};
