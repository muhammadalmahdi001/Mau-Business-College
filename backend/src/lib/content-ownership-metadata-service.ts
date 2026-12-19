// A43 CNT042 — content ownership metadata: who owns each lesson (author or department), transfer of ownership with a trail, and a list of orphaned lessons whose owner left.
import { prisma } from "./prisma.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  audit,
  notify,
  isStaffRole,
  fail,
  CONTENT_MANAGERS,
  type Actor,
} from "./a43-kit.js";
export async function transfer(actor: Actor, lessonId: string, toUserId: string, note?: string) {
  const l = await mustTeachLesson(actor, lessonId);
  const u = await prisma.user.findUnique({
    where: { id: toUserId },
    select: { id: true, role: true, isActive: true },
  });
  if (!u || !u.isActive) return fail(404, "That user is not active.");
  if (!(u.role === "TRAINER" || (CONTENT_MANAGERS as readonly string[]).includes(u.role)))
    fail(400, "Content can only be owned by a trainer or a content manager.");
  const s = await settingOf(lessonId);
  if (
    s?.ownerUserId &&
    s.ownerUserId !== actor.id &&
    !(CONTENT_MANAGERS as readonly string[]).includes(actor.role)
  )
    fail(403, "Only the owner or a content manager can transfer ownership.");
  await upsertSetting(lessonId, actor.id, {
    ownerUserId: toUserId,
    ownerNote: note?.slice(0, 300) ?? null,
  });
  await audit(actor.id, "lesson.ownership", "Lesson", lessonId, {
    from: s?.ownerUserId,
    to: toUserId,
  });
  await notify(toUserId, "You now own a lesson", `${l.title} (${l.courseTitle})`);
  return { lessonId, ownerUserId: toUserId };
}
export async function claim(actor: Actor, lessonId: string) {
  const l = await mustTeachLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  if (s?.ownerUserId && s.ownerUserId !== actor.id) fail(409, "This lesson already has an owner.");
  await upsertSetting(lessonId, actor.id, { ownerUserId: actor.id });
  return { lessonId, title: l.title, ownerUserId: actor.id };
}
export async function show(actor: Actor, lessonId: string) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  const o = s?.ownerUserId
    ? await prisma.user.findUnique({
        where: { id: s.ownerUserId },
        select: { id: true, email: true, isActive: true },
      })
    : null;
  return {
    lessonId,
    owner: o ? { id: o.id, name: o.email, active: o.isActive } : null,
    note: isStaffRole(actor.role) ? (s?.ownerNote ?? null) : null,
  };
}
export async function orphaned(actor: Actor, courseId: string) {
  if (!isStaffRole(actor.role)) fail(403, "For staff.");
  const mods = await prisma.courseModule.findMany({ where: { courseId }, select: { id: true } });
  const ls = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) } },
    select: { id: true, title: true },
    take: 3000,
  });
  const ss = await prisma.a43LessonSetting.findMany({
    where: { lessonId: { in: ls.map((l) => l.id) } },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: ss.map((s) => s.ownerUserId).filter((x): x is string => !!x) } },
    select: { id: true, isActive: true },
  });
  return ls
    .filter((l) => {
      const s = ss.find((x) => x.lessonId === l.id);
      return !s?.ownerUserId || users.find((u) => u.id === s.ownerUserId)?.isActive === false;
    })
    .map((l) => ({
      lessonId: l.id,
      title: l.title,
      reason: ss.find((x) => x.lessonId === l.id)?.ownerUserId ? "owner inactive" : "no owner",
    }));
}
