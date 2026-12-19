// A39 ONB003 — administrator onboarding workflow. begin() starts the checklist (creating the template from the starter content the first time), mine() shows it with progress and the next item, tick() records an item as done, and finishing every required item completes onboarding (audited, with a notification). Staff with the right role publish a new template version with editTemplate(); people already part-way keep the version they started on.
import { fail } from "./a35-kit.js";
import { seedStarter } from "./help-seed.js";
import { ADMIN_CHECKLIST } from "./help-content-defaults.js";
import {
  start,
  tick as tickItem,
  view,
  publishTemplate,
  type Actor,
} from "./onboarding-checklist-kit.js";
import type { TemplateItem } from "./a39-onb-rules.js";
const AUD = "administrator",
  WHO = [
    "SUPER_ADMIN",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "REGISTRAR",
    "FINANCE_OFFICER",
    "ACCOUNTANT",
    "HR_OFFICER",
    "QA_OFFICER",
    "ICT_ADMIN",
    "LIBRARIAN",
    "ADMISSIONS_OFFICER",
    "EXAMINATION_OFFICER",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "COUNSELLOR",
    "CAREER_OFFICER",
    "ATTACHMENT_OFFICER",
  ],
  EDIT = ["SUPER_ADMIN", "PRINCIPAL", "HR_OFFICER", "ICT_ADMIN"];
export async function begin(user: Actor) {
  if (!WHO.includes(user.role)) return fail(403, "This checklist is for administrators.");
  await seedStarter();
  return start(AUD, user, ADMIN_CHECKLIST);
}
export const mine = (user: Actor) => view(user.id, AUD);
export const tick = (user: Actor, key: string, done = true) =>
  WHO.includes(user.role)
    ? tickItem(AUD, user, key, done)
    : fail(403, "This checklist is for administrators.");
export const editTemplate = (actor: Actor, items: TemplateItem[]) =>
  publishTemplate(AUD, actor, items, EDIT);
