// A43 MOB010 — mobile progress view: percent per course and module, lessons left, estimated minutes left, a streak of days with activity, and what to do next.
import { prisma } from "./prisma.js";
import { myCourseIds, mustStudent, courseLessonRows } from "./a43-mob-core.js";
import type { Actor } from "./a43-kit.js";
export async function summary(actor: Actor, now = new Date()) {
  const sid = await mustStudent(actor);
  const courses = await prisma.course.findMany({
    where: { id: { in: await myCourseIds(actor) } },
    select: { id: true, title: true },
  });
  const out = [];
  for (const c of courses) {
    const { mods, ls } = await courseLessonRows(c.id);
    const done = new Set(
      (
        await prisma.lessonProgress.findMany({
          where: { studentId: sid, lessonId: { in: ls.map((l) => l.id) } },
          select: { lessonId: true },
        })
      ).map((d) => d.lessonId),
    );
    const left = ls.filter((l) => !done.has(l.id));
    out.push({
      courseId: c.id,
      title: c.title,
      percent: ls.length ? Math.round(((ls.length - left.length) / ls.length) * 100) : 0,
      lessonsLeft: left.length,
      minutesLeft: left.reduce((s, l) => s + (l.durationMins ?? 10), 0),
      modules: mods.map((m) => {
        const items = ls.filter((l) => l.moduleId === m.id);
        return {
          id: m.id,
          title: m.title,
          percent: items.length
            ? Math.round((items.filter((i) => done.has(i.id)).length / items.length) * 100)
            : 0,
        };
      }),
      next: left[0] ? { id: left[0].id, title: left[0].title } : null,
    });
  }
  const days = await prisma.lessonProgress.findMany({
    where: { studentId: sid, completedAt: { gte: new Date(now.getTime() - 60 * 86_400_000) } },
    select: { completedAt: true },
    take: 3000,
  });
  const set = new Set(days.map((d) => d.completedAt!.toISOString().slice(0, 10)));
  let streak = 0;
  for (let i = set.has(now.toISOString().slice(0, 10)) ? 0 : 1; i < 60; i++) {
    if (set.has(new Date(now.getTime() - i * 86_400_000).toISOString().slice(0, 10))) streak++;
    else break;
  }
  return { courses: out, streakDays: streak, activeDaysLast60: set.size };
}
