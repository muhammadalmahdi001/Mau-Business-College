// A39 ONB — seeds the starter help articles and onboarding templates. Idempotent and never overwrites edits; called when a person first needs the content and from the ops console.
import { ensure } from "./help-article-kit.js";
import { ensureTemplate } from "./onboarding-checklist-kit.js";
import * as D from "./help-content-defaults.js";
const ARTICLES = [
  D.TUTORIAL_COURSE_NAV,
  D.TUTORIAL_ASSIGNMENT,
  D.TUTORIAL_QUIZ,
  D.TUTORIAL_LIVE,
  D.TUTORIAL_LIBRARY,
  D.GUIDE_AI,
  D.GUIDANCE_INTEGRITY,
  D.GUIDANCE_ACCESSIBILITY,
  D.GUIDE_COURSE_DESIGN,
  D.GUIDE_ASSESSMENT_DESIGN,
  D.GUIDE_ADMIN_OPS,
];
let seeded = false;
export async function seedStarter(force = false) {
  if (seeded && !force) return { articles: 0, cached: true };
  for (const a of ARTICLES) await ensure(a);
  await ensureTemplate("student", D.STUDENT_CHECKLIST);
  await ensureTemplate("trainer", D.TRAINER_CHECKLIST);
  await ensureTemplate("administrator", D.ADMIN_CHECKLIST);
  seeded = true;
  return { articles: ARTICLES.length, templates: 3 };
}
