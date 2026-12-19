// A43 CNT008 — archive lessons: hide a lesson from learners without deleting it, keep who/why, restore later, list what is archived.
import { prisma } from "./prisma.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  audit,
  fail,
  isStaffRole,
  type Actor,
} from "./a43-kit.js";
export async function archive(actor: Actor, lessonId: string, reason: string) {
  const l = await mustTeachLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  if (s?.archivedAt) fail(409, "This lesson is already archived.");
  if (reason.trim().length < 3) fail(400, "Say why the lesson is being archived.");
  await prisma.lesson.update({ where: { id: lessonId }, data: { isPublished: false } });
  await upsertSetting(lessonId, actor.id, {
    archivedAt: new Date(),
    archivedById: actor.id,
    archiveReason: reason.trim().slice(0, 300),
  });
  await audit(actor.id, "lesson.archive", "Lesson", lessonId, { reason, course: l.courseId });
  return { lessonId, archived: true, title: l.title };
}
export async function restore(actor: Actor, lessonId: string) {
  await mustTeachLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  if (!s?.archivedAt) fail(409, "This lesson is not archived.");
  await prisma.lesson.update({ where: { id: lessonId }, data: { isPublished: true } });
  await upsertSetting(lessonId, actor.id, {
    archivedAt: null,
    archivedById: null,
    archiveReason: null,
  });
  await audit(actor.id, "lesson.restore", "Lesson", lessonId);
  return { lessonId, archived: false };
}
export async function listArchived(actor: Actor, courseId: string) {
  if (!isStaffRole(actor.role)) fail(403, "Archived lessons are for staff.");
  const mods = await prisma.courseModule.findMany({
    where: { courseId },
    select: { id: true, title: true },
    take: 200,
  });
  const lessons = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true, moduleId: true },
    take: 2000,
  });
  const rows = await prisma.a43LessonSetting.findMany({
    where: { lessonId: { in: lessons.map((l) => l.id) }, archivedAt: { not: null } },
    take: 2000,
  });
  return rows.map((r) => ({
    lessonId: r.lessonId,
    title: lessons.find((l) => l.id === r.lessonId)?.title,
    module: mods.find((m) => m.id === lessons.find((l) => l.id === r.lessonId)?.moduleId)?.title,
    archivedAt: r.archivedAt,
    reason: r.archiveReason,
    archivedById: r.archivedById,
  }));
}
export async function status(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  return {
    archived: !!s?.archivedAt,
    archivedAt: s?.archivedAt ?? null,
    reason: isStaffRole(actor.role) ? (s?.archiveReason ?? null) : null,
  };
}
