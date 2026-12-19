// A41 ANA011 — lesson and video engagement for a course: how many learners open each lesson, finish it, replay it, and where interest falls away in course order. The platform records lesson opens and completions (not seconds watched), and the report says so.
import { prisma } from "./prisma.js";
import { lessonEngagement, type LessonFacts } from "./a41-ana-rules.js";
import { courseIdsFor, enrolledUsers, table } from "./analytics-report-kit.js";
import type { Actor } from "./a41-kit.js";
export async function report(actor: Actor, courseId: string, o: { videoOnly?: boolean } = {}) {
  await courseIdsFor(actor, courseId);
  const people = await enrolledUsers(courseId),
    userIds = new Set(people.map((p) => p.userId)),
    studentIds = new Set(people.map((p) => p.id));
  const modules = await prisma.courseModule.findMany({
    where: { courseId },
    include: {
      lessons: {
        select: { id: true, title: true, order: true, contentType: true, durationMins: true },
      },
    },
    orderBy: { order: "asc" },
  });
  const lessons = modules
      .flatMap((m) => m.lessons.map((l) => ({ ...l, moduleTitle: m.title, moduleOrder: m.order })))
      .filter((l) => !o.videoOnly || l.contentType === "video"),
    ids = lessons.map((l) => l.id);
  const [views, done] = await Promise.all([
    prisma.lessonView.findMany({
      where: { courseId, lessonId: { in: ids } },
      select: { lessonId: true, userId: true },
      take: 200000,
    }),
    prisma.lessonProgress.findMany({
      where: { lessonId: { in: ids } },
      select: { lessonId: true, studentId: true },
      take: 200000,
    }),
  ]);
  const viewers = new Map<string, Set<string>>(),
    counts = new Map<string, number>(),
    fin = new Map<string, Set<string>>();
  for (const v of views)
    if (userIds.has(v.userId)) {
      (viewers.get(v.lessonId) ?? viewers.set(v.lessonId, new Set()).get(v.lessonId)!).add(
        v.userId,
      );
      counts.set(v.lessonId, (counts.get(v.lessonId) ?? 0) + 1);
    }
  for (const d of done)
    if (studentIds.has(d.studentId))
      (fin.get(d.lessonId) ?? fin.set(d.lessonId, new Set()).get(d.lessonId)!).add(d.studentId);
  const facts: LessonFacts[] = lessons.map((l) => ({
    id: l.id,
    title: l.title,
    moduleTitle: l.moduleTitle,
    moduleOrder: l.moduleOrder,
    order: l.order,
    contentType: l.contentType,
    durationMins: l.durationMins,
    viewers: Math.max(viewers.get(l.id)?.size ?? 0, 0),
    views: counts.get(l.id) ?? 0,
    completions: Math.min(
      fin.get(l.id)?.size ?? 0,
      Math.max(viewers.get(l.id)?.size ?? 0, fin.get(l.id)?.size ?? 0),
    ),
  }));
  return {
    courseId,
    ...lessonEngagement(facts, people.length),
    limitation:
      "Based on lesson opens and learner-marked completion; seconds watched are not recorded.",
  };
}
export async function asTable(actor: Actor, courseId: string, videoOnly = false) {
  const r = await report(actor, courseId, { videoOnly });
  return table(
    "engagement",
    "Lesson engagement",
    [
      { key: "module", label: "Module" },
      { key: "lesson", label: "Lesson" },
      { key: "type", label: "Type" },
      { key: "viewers", label: "Learners opened" },
      { key: "viewRate", label: "Opened %" },
      { key: "finishRate", label: "Finished %" },
      { key: "replaysPerViewer", label: "Opens per learner" },
      { key: "dropFromPrevious", label: "Drop vs previous" },
      { key: "band", label: "Band" },
    ],
    r.rows,
    r.limitation,
  );
}
