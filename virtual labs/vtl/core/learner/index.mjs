// Public surface of the learner subsystem used by core/app.mjs.
import { ensureCard } from "./reviews.mjs";
import { logRun } from "./runlog.mjs";
import { getProfile } from "./personal.mjs";

export { handleLearnerRoute, ROUTE_COUNT } from "./routes.mjs";

/**
 * Called after every feature run (success or failure). It must never break the run itself,
 * so failures here are swallowed after being logged to the audit trail.
 */
export function recordRun({ store, user, service, input, outcome }) {
  try {
    const entry = logRun(store, user, service, input, outcome);
    if (entry && outcome.ok && user.role === "student") {
      const S = store.scope(`learner:${user.id}`);
      ensureCard(S, service.id, new Date(), getProfile(S).tzOffsetMin);
    }
    return entry;
  } catch (e) {
    try {
      store.audit(user.id, "learner.record.error", service.id, {
        message: String(e.message).slice(0, 200),
      });
    } catch {
      /* nothing more to do */
    }
    return null;
  }
}
