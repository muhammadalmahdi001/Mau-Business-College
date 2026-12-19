// A43 CNT037 — conditional content release for single lessons: open on a date, N days after another lesson is finished, or N days after enrolment; reads the same facts as path rules.
import { prisma } from "./prisma.js";
import { lessonAvailability } from "./a43-cnt-rules.js";
import {
  mustTeachLesson,
  mustSeeLesson,
  upsertSetting,
  settingOf,
  studentIdOf,
  parseJsonArray,
  groupsOf,
  fail,
  type Actor,
} from "./a43-kit.js";
export async function set(
  actor: Actor,
  lessonId: string,
  rule: {
    releaseAt?: Date | null;
    releaseAfterLessonId?: string | null;
    releaseAfterDays?: number | null;
  },
) {
  const l = await mustTeachLesson(actor, lessonId);
  if (rule.releaseAfterLessonId) {
    const o = await prisma.lesson.findUnique({
      where: { id: rule.releaseAfterLessonId },
      select: { moduleId: true },
    });
    const m =
      o &&
      (await prisma.courseModule.findUnique({
        where: { id: o.moduleId },
        select: { courseId: true },
      }));
    if (!m || m.courseId !== l.courseId)
      fail(400, "The earlier lesson must be in the same course.");
    if (rule.releaseAfterLessonId === lessonId) fail(400, "A lesson cannot wait for itself.");
  }
  if (rule.releaseAfterDays != null && !rule.releaseAfterLessonId && rule.releaseAfterDays < 0)
    fail(400, "Days must be 0 or more.");
  await upsertSetting(lessonId, actor.id, {
    releaseAt: rule.releaseAt ?? null,
    releaseAfterLessonId: rule.releaseAfterLessonId ?? null,
    releaseAfterDays: rule.releaseAfterDays ?? null,
  });
  return { lessonId, ...rule };
}
export async function state(actor: Actor, lessonId: string, now = new Date()) {
  await mustSeeLesson(actor, lessonId);
  const s = await settingOf(lessonId);
  const sid = await studentIdOf(actor.id);
  let anchor: Date | null = null,
    enrolled: Date | null = null,
    done: string[] = [];
  if (sid) {
    done = (
      await prisma.lessonProgress.findMany({
        where: { studentId: sid },
        select: { lessonId: true },
        take: 3000,
      })
    ).map((x) => x.lessonId);
    if (s?.releaseAfterLessonId)
      anchor =
        (
          await prisma.lessonProgress.findUnique({
            where: { studentId_lessonId: { studentId: sid, lessonId: s.releaseAfterLessonId } },
          })
        )?.completedAt ?? null;
    enrolled =
      (
        await prisma.enrollment.findFirst({
          where: { studentId: sid },
          orderBy: { createdAt: "asc" },
          select: { createdAt: true },
        })
      )?.createdAt ?? null;
  }
  const r = lessonAvailability(
    {
      visibility: "all",
      visibleGroups: [],
      releaseAt: s?.releaseAt ?? null,
      releaseAfterDays: s?.releaseAfterDays ?? null,
      expiresAt: null,
      expiryAction: "hide",
      archived: false,
      prerequisites: [],
    },
    {
      role: actor.role,
      groups: await groupsOf(actor.id),
      completedLessonIds: done,
      releaseAnchorCompletedAt: s?.releaseAfterLessonId ? anchor : null,
      enrolledAt: enrolled,
    },
    now,
  );
  void parseJsonArray;
  return {
    lessonId,
    ...r,
    rule: s
      ? {
          releaseAt: s.releaseAt,
          releaseAfterLessonId: s.releaseAfterLessonId,
          releaseAfterDays: s.releaseAfterDays,
        }
      : null,
  };
}
