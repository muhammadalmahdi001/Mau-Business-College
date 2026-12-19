// A40 PERF001 — horizontal application scaling. Checks that this deployment can run several instances side by side (stateless auth, shared upload volume, database pool sizing, in-memory stores) and stores the findings. Black: needs real hosting with more than one instance.
import { scalingReadiness } from "./a40-perf-rules.js";
import { history, mustAdmin, scanLocalState, store, type Actor } from "./infra-readiness-kit.js";
export const check = (
  actor: Actor,
  env: Record<string, string | undefined> = process.env,
  now = new Date(),
) => {
  mustAdmin(actor);
  return store(actor, "PERF001", scalingReadiness(env, scanLocalState()), undefined, now);
};
export const runs = (actor: { role: string }) => history(actor, "PERF001");
