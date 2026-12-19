// A43 MOB002 — mobile dashboard: one small, cache-friendly payload (ETag) with continue-learning, next deadlines, next live class, unread count and overall progress, so the phone makes one request.
import { prisma } from "./prisma.js";
import { etagOf } from "./a43-mob-rules.js";
import { myCourseIds, mustStudent } from "./a43-mob-core.js";
import type { Actor } from "./a43-kit.js";
export async function build(actor: Actor, now = new Date()) {
  const sid = await mustStudent(actor);
  const courseIds = await myCourseIds(actor);
  const courses = await prisma.course.findMany({
    where: { id: { in: courseIds } },
    select: { id: true, title: true },
    take: 50,
  });
  const mods = await prisma.courseModule.findMany({
    where: { courseId: { in: courseIds } },
    select: { id: true, courseId: true },
  });
  const lessons = await prisma.lesson.findMany({
    where: { moduleId: { in: mods.map((m) => m.id) }, isPublished: true },
    select: { id: true, title: true, moduleId: true, order: true },
    orderBy: { order: "asc" },
    take: 4000,
  });
  const done = await prisma.lessonProgress.findMany({
    where: { studentId: sid, lessonId: { in: lessons.map((l) => l.id) } },
    select: { lessonId: true, completedAt: true },
    take: 4000,
  });
  const doneSet = new Set(done.map((d) => d.lessonId));
  const courseOf = (lessonId: string) =>
    mods.find((m) => m.id === lessons.find((l) => l.id === lessonId)?.moduleId)?.courseId;
  const perCourse = courses.map((c) => {
    const ls = lessons.filter((l) => courseOf(l.id) === c.id);
    const d = ls.filter((l) => doneSet.has(l.id)).length;
    const next = ls.find((l) => !doneSet.has(l.id));
    return {
      courseId: c.id,
      title: c.title,
      lessons: ls.length,
      done: d,
      percent: ls.length ? Math.round((d / ls.length) * 100) : 0,
      next: next ? { id: next.id, title: next.title } : null,
    };
  });
  const deadlines = await prisma.assignment.findMany({
    where: { courseId: { in: courseIds }, status: "PUBLISHED", dueAt: { gte: now } },
    orderBy: { dueAt: "asc" },
    take: 5,
    select: { id: true, title: true, dueAt: true, courseId: true },
  });
  const live = await prisma.liveClassSession.findFirst({
    where: {
      courseId: { in: courseIds },
      status: { in: ["SCHEDULED", "LIVE"] },
      scheduledAt: { gte: new Date(now.getTime() - 3 * 3600_000) },
    },
    orderBy: { scheduledAt: "asc" },
    select: { id: true, title: true, scheduledAt: true, status: true },
  });
  const unread = await prisma.notification.count({ where: { userId: actor.id, readAt: null } });
  const total = perCourse.reduce((s, c) => s + c.lessons, 0),
    dn = perCourse.reduce((s, c) => s + c.done, 0);
  const body = {
    generatedAt: now.toISOString(),
    overallPercent: total ? Math.round((dn / total) * 100) : 0,
    continueLearning: perCourse
      .filter((c) => c.next)
      .sort((a, b) => b.percent - a.percent)
      .slice(0, 3),
    courses: perCourse,
    deadlines: deadlines.map((d) => ({
      id: d.id,
      title: d.title,
      dueAt: d.dueAt,
      hoursLeft: Math.max(0, Math.round((d.dueAt.getTime() - now.getTime()) / 3_600_000)),
    })),
    nextLive: live,
    unread,
  };
  return { etag: etagOf({ ...body, generatedAt: undefined }), body };
}
export const unchanged = (ifNoneMatch: string | undefined, etag: string) =>
  !!ifNoneMatch && ifNoneMatch === etag;
