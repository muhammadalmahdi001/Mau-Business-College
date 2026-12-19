// A39 ONB002 — trainer onboarding workflow. begin() starts the checklist (creating the template from the starter content the first time), mine() shows it with progress and the next item, tick() records an item as done, and finishing every required item completes onboarding (audited, with a notification). Staff with the right role publish a new template version with editTemplate(); people already part-way keep the version they started on.
import { fail } from "./a35-kit.js";
import { seedStarter } from "./help-seed.js";
import { TRAINER_CHECKLIST } from "./help-content-defaults.js";
import {
  start,
  tick as tickItem,
  view,
  publishTemplate,
  type Actor,
} from "./onboarding-checklist-kit.js";
import type { TemplateItem } from "./a39-onb-rules.js";
const AUD = "trainer",
  WHO = ["TRAINER"],
  EDIT = ["SUPER_ADMIN", "HR_OFFICER", "QA_OFFICER", "PRINCIPAL", "DEPARTMENT_HEAD"];
export async function begin(user: Actor) {
  if (!WHO.includes(user.role)) return fail(403, "This checklist is for trainers.");
  await seedStarter();
  return start(AUD, user, TRAINER_CHECKLIST);
}
export const mine = (user: Actor) => view(user.id, AUD);
export const tick = (user: Actor, key: string, done = true) =>
  WHO.includes(user.role)
    ? tickItem(AUD, user, key, done)
    : fail(403, "This checklist is for trainers.");
export const editTemplate = (actor: Actor, items: TemplateItem[]) =>
  publishTemplate(AUD, actor, items, EDIT);
