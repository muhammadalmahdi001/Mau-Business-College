// A43 CNT043 — content licensing metadata: record a lesson's licence, check a planned use (reuse, change, commercial) against it, and report lessons with no licence.
import { prisma } from "./prisma.js";
import { LICENCES, licenceCheck } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  isStaffRole,
  fail,
  type Actor,
} from "./a43-kit.js";
export const catalogue = () => Object.entries(LICENCES).map(([code, l]) => ({ code, ...l }));
export async function set(
  actor: Actor,
  lessonId: string,
  input: { licence: string; licenceUrl?: string | null },
) {
  await mustTeachLesson(actor, lessonId);
  if (!LICENCES[input.licence]) fail(400, "Choose one of the listed licences.");
  if (input.licenceUrl && !/^https?:\/\//.test(input.licenceUrl))
    fail(400, "The licence link must start with http or https.");
  await upsertSetting(lessonId, actor.id, {
    licence: input.licence,
    licenceUrl: input.licenceUrl ?? null,
  });
  return { lessonId, ...input };
}
export async function checkUse(
  actor: Actor,
  lessonId: string,
  use: { reuseInOtherCourse?: boolean; modify?: boolean; commercial?: boolean },
) {
  await mustTeachLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  return { lessonId, licence: s?.licence ?? null, ...licenceCheck(s?.licence ?? null, use) };
}
export async function show(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  const l = s?.licence ? LICENCES[s.licence] : null;
  return {
    lessonId,
    licence: s?.licence ?? null,
    name: l?.name ?? null,
    url: s?.licenceUrl || l?.url || null,
  };
}
export async function unlicensed(actor: Actor, courseId: string) {
  if (!isStaffRole(actor.role)) fail(403, "For staff.");
  const mods = await prisma.courseModule.findMany({ where: { courseId }, select: { id: true } });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true },
    take: 3000,
  });
  const ss = await prisma.a43LessonSetting.findMany({
    where: { lessonId: { in: ls.map((l) => l.id) }, licence: { not: null } },
    select: { lessonId: true },
  });
  const have = new Set(ss.map((s) => s.lessonId));
  return ls.filter((l) => !have.has(l.id)).map((l) => ({ lessonId: l.id, title: l.title }));
}
