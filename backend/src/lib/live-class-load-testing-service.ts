// A40 PERF018 — concurrent live-class workload testing: many attendees join and poll status together. `requirements` gives the join and polling rates; the plan exercises the LMS side of live classes (join tokens, status, attendance), not the conferencing media.
import { LIVE_CLASS_PLAN, liveClassRequiredRps } from "./a40-perf-rules.js";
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
  !Number.isInteger(n) || n < 10 || n > 10_000 ? fail(400, "Attendees: 10 to 10,000.") : null;
export const plan = (actor: Actor, attendees = 300) => {
  allow(actor);
  bad(attendees);
  return describe(LIVE_CLASS_PLAN(attendees));
};
export const requirements = (actor: Actor, attendees: number, pollSec = 15) => {
  allow(actor);
  bad(attendees);
  if (pollSec < 3 || pollSec > 120) return fail(400, "Polling interval: 3 to 120 seconds.");
  return { attendees, pollSec, ...liveClassRequiredRps(attendees, pollSec) };
};
export const script = (actor: Actor, attendees = 300, baseUrl?: string) => {
  allow(actor);
  bad(attendees);
  return scripts(LIVE_CLASS_PLAN(attendees), baseUrl);
};
export const recordResult = (actor: Actor, attendees: number, r: RunInput) => {
  bad(attendees);
  return record(actor, LIVE_CLASS_PLAN(attendees), r);
};
