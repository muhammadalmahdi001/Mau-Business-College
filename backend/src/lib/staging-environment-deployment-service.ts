// A41 REL003 — deployment to staging. Requires an approved release with notes, a successful test deployment of the same release with passing smoke tests, all secrets present, no unreviewed destructive migrations and no open staging failure. Records the checks and the outcome; the pipeline performs the rollout.
import * as kit from "./environment-deployment-kit.js";
import type { Actor } from "./a41-kit.js";
export const request = (actor: Actor, releaseId: string, note?: string) =>
  kit.request(actor, "staging", releaseId, note);
export const finish = (actor: Actor, id: string, outcome: "succeeded" | "failed", note?: string) =>
  kit.finish(actor, id, outcome, note);
export const history = (actor: Actor) => kit.history(actor, "staging");
export const current = () => kit.current("staging");
