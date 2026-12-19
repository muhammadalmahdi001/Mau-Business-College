// A41 WEL003 — study-skills resources (note-taking, reading, memory, writing). Staff publish them with tags; a learner's list puts first the ones that match the difficulties they have open (comprehension, language, practice).
import * as kit from "./wellbeing-resource-kit.js";
import { rankForStudent } from "./a41-wel-rules.js";
import type { Actor } from "./a41-kit.js";
export const publish = (actor: Actor, o: Parameters<typeof kit.create>[2]) =>
  kit.create(actor, "study_skills", o);
export async function forMe(actor: Actor) {
  const rows = await kit.listKind("study_skills", kit.audiencesFor(actor.role));
  return rankForStudent(rows, actor.role === "STUDENT" ? await kit.openCategories(actor.id) : []);
}
export const opened = (actor: Actor, id: string, helpful?: boolean) =>
  kit.view(actor.id, id, helpful);
