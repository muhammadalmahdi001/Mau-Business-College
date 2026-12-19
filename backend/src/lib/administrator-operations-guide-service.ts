// A39 ONB025 — administrator-operations guide. Opens the guide for the roles it is written for (starter text editable by staff as a help article), records each step a reader finishes, and reports how many people have worked through it. Readers outside the audience get no page, so each role sees only the guidance meant for it.
import { fail } from "./a35-kit.js";
import { seedStarter } from "./help-seed.js";
import {
  completionOf,
  open as openArticle,
  tick as tickStep,
  type Actor,
} from "./help-article-kit.js";
const SLUG = "guide-administrator-operations",
  STATS = [
    "SUPER_ADMIN",
    "QA_OFFICER",
    "PRINCIPAL",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "HR_OFFICER",
  ];
export async function open(user: Actor) {
  await seedStarter();
  return openArticle(user, SLUG, ["guide", "tutorial"]);
}
export const step = (user: Actor, index: number, done = true) => tickStep(user, SLUG, index, done);
export const stats = async (actor: { role: string }) =>
  STATS.includes(actor.role) ? completionOf(SLUG) : fail(403, "Not allowed.");
