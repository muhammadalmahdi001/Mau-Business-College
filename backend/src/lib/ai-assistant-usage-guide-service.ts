// A39 ONB010 — AI learning assistant usage guide. Provides the step-by-step guide (starter text written for this platform, editable by staff as a help article), opens it for a learner with their saved progress, records each step they finish, and shows how many learners have started and finished it. Finishing every step marks it complete in their onboarding checklist's help links.
import { seedStarter } from "./help-seed.js";
import {
  acknowledge as ack,
  completionOf,
  open as openArticle,
  tick as tickStep,
  type Actor,
} from "./help-article-kit.js";
import { fail } from "./a35-kit.js";
const SLUG = "guide-ai-assistant-usage",
  STATS = [
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "PROGRAMME_COORDINATOR",
    "DEPARTMENT_HEAD",
    "PRINCIPAL",
  ];
export async function open(user: Actor) {
  await seedStarter();
  return openArticle(user, SLUG, ["tutorial", "guide"]);
}
export const step = (user: Actor, index: number, done = true) => tickStep(user, SLUG, index, done);
export const finish = (user: Actor) => ack(user, SLUG);
export const stats = async (actor: { role: string }) =>
  STATS.includes(actor.role) ? completionOf(SLUG) : fail(403, "Not allowed.");
