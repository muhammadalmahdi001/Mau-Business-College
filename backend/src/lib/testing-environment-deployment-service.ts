// A41 REL002 — deployment to the testing environment. A release (even a draft) can go to "test" once its secrets are present and no earlier test deployment is left failed; this is the first rung of the test → staging → production ladder. Records the checks and the outcome; the pipeline performs the rollout.
import * as kit from "./environment-deployment-kit.js";
import type { Actor } from "./a41-kit.js";
export const request = (actor: Actor, releaseId: string, note?: string) =>
  kit.request(actor, "test", releaseId, note);
export const finish = (actor: Actor, id: string, outcome: "succeeded" | "failed", note?: string) =>
  kit.finish(actor, id, outcome, note);
export const history = (actor: Actor) => kit.history(actor, "test");
export const current = () => kit.current("test");
