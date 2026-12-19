// A43 CNT039 — content access expiry: a lesson can stop being available on a date (hidden or left read-only); the sweep archives or hides what has expired and warns the trainer a week before.
import { prisma } from "./prisma.js";
import { lessonAvailability } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  notify,
  fail,
  type Actor,
} from "./a43-kit.js";
export async function set(
  actor: Actor,
  lessonId: string,
  input: { expiresAt: Date | null; action: "hide" | "readonly" },
) {
  await mustTeachLesson(actor, lessonId);
  if (input.expiresAt && input.expiresAt.getTime() < Date.now() - 60_000)
    fail(400, "The expiry date is already past.");
  await upsertSetting(lessonId, actor.id, {
    expiresAt: input.expiresAt,
    expiryAction: input.action,
  });
  return { lessonId, ...input };
}
export async function status(actor: Actor, lessonId: string, now = new Date()) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  const r = lessonAvailability(
    {
      visibility: "all",
      visibleGroups: [],
      releaseAt: null,
      releaseAfterDays: null,
      expiresAt: s?.expiresAt ?? null,
      expiryAction: s?.expiryAction ?? "hide",
      archived: false,
      prerequisites: [],
    },
    {
      role: actor.role,
      groups: [],
      completedLessonIds: [],
      releaseAnchorCompletedAt: null,
      enrolledAt: null,
    },
    now,
  );
  const daysLeft = s?.expiresAt
    ? Math.ceil((s.expiresAt.getTime() - now.getTime()) / 86_400_000)
    : null;
  return {
    lessonId,
    expiresAt: s?.expiresAt ?? null,
    action: s?.expiryAction ?? "hide",
    available: r.available,
    readOnly: !!s?.expiresAt && s.expiresAt <= now && s.expiryAction === "readonly",
    daysLeft,
  };
}
export async function sweep(now = new Date()) {
  const soon = await prisma.a43LessonSetting.findMany({
    where: { expiresAt: { gt: now, lte: new Date(now.getTime() + 7 * 86_400_000) } },
    take: 500,
  });
  let warned = 0;
  for (const s of soon) {
    if (!s.ownerUserId) continue;
    const l = await prisma.lesson.findUnique({
      where: { id: s.lessonId },
      select: { title: true },
    });
    await notify(
      s.ownerUserId,
      "Lesson access ends soon",
      `"${l?.title ?? "A lesson"}" stops being available on ${s.expiresAt!.toISOString().slice(0, 10)}.`,
    );
    warned++;
  }
  const gone = await prisma.a43LessonSetting.findMany({
    where: { expiresAt: { lte: now }, expiryAction: "hide", archivedAt: null },
    take: 500,
  });
  let hidden = 0;
  for (const s of gone) {
    await prisma.lesson
      .update({ where: { id: s.lessonId }, data: { isPublished: false } })
      .catch(() => undefined);
    await prisma.a43LessonSetting.update({
      where: { id: s.id },
      data: { archivedAt: now, archiveReason: "Access expired" },
    });
    hidden++;
  }
  return { warned, hidden };
}
