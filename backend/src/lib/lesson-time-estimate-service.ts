// A43 CNT025 — lesson time estimates: reading time from the words, plus video, tables, formulas, images and self-checks; a trainer's own figure wins and is shown as such.
import { prisma } from "./prisma.js";
import { estimateMinutes, stripTags } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  fail,
  type Actor,
} from "./a43-kit.js";
async function compute(lessonId: string) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { contentBody: true, durationMins: true, contentType: true },
  });
  const s = await settingOf(lessonId);
  const body = l?.contentBody ?? "";
  const checks = await prisma.a43SelfCheck.count({ where: { lessonId } });
  const video = l?.contentType === "video" ? (l.durationMins ?? 0) * 60 : 0;
  return estimateMinutes({
    text: stripTags(body),
    videoSeconds: video,
    selfChecks: checks,
    images: (body.match(/<img\b/gi) ?? []).length,
    tables: (body.match(/<table\b/gi) ?? []).length,
    formulas: (body.match(/<math\b|\$[^$]+\$/g) ?? []).length,
    explicit: s?.estimatedMinutes ?? null,
  });
}
export async function mine(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  return { lessonId, ...(await compute(lessonId)) };
}
export async function set(actor: Actor, lessonId: string, minutes: number | null) {
  await mustTeachLesson(actor, lessonId);
  if (minutes != null && (minutes < 1 || minutes > 600))
    fail(400, "Give a time between 1 and 600 minutes.");
  await upsertSetting(lessonId, actor.id, { estimatedMinutes: minutes });
  return { lessonId, ...(await compute(lessonId)) };
}
export async function courseTotal(actor: Actor, courseId: string) {
  const mods = await prisma.courseModule.findMany({ where: { courseId }, select: { id: true } });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) }, isPublished: true },
    select: { id: true },
    take: 1000,
  });
  let total = 0;
  for (const l of ls) total += (await compute(l.id)).minutes;
  return {
    courseId,
    lessons: ls.length,
    minutes: total,
    hours: Math.round((total / 60) * 10) / 10,
  };
}
