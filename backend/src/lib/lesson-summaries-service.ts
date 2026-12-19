// A43 CNT057 — lesson summaries: the trainer writes a short summary, or the system drafts one from the lesson's key sentences for the trainer to edit; shown at the top of the lesson.
import { prisma } from "./prisma.js";
import { summarise, stripTags, words } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  fail,
  type Actor,
} from "./a43-kit.js";
export async function draft(actor: Actor, lessonId: string, sentences = 3) {
  await mustTeachLesson(actor, lessonId);
  const b =
    (await prisma.lesson.findUnique({ where: { id: lessonId }, select: { contentBody: true } }))
      ?.contentBody ?? "";
  if (words(stripTags(b)) < 40) fail(409, "The lesson is too short to summarise.");
  return { summary: summarise(b, Math.min(Math.max(sentences, 1), 6)), auto: true };
}
export async function save(
  actor: Actor,
  lessonId: string,
  input: { summary: string; auto?: boolean },
) {
  await mustTeachLesson(actor, lessonId);
  const s = input.summary.trim();
  if (s.length < 20) fail(400, "A summary needs at least a sentence.");
  if (s.length > 1200) fail(400, "Keep the summary under 1,200 characters.");
  await upsertSetting(lessonId, actor.id, { summary: s, summaryAuto: !!input.auto });
  return { lessonId, summary: s };
}
export async function show(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  return { lessonId, summary: s?.summary ?? null, drafted: s?.summaryAuto ?? false };
}
