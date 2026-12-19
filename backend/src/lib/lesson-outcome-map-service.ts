// A38 CMP004 — lesson learning-outcome mapping. A trainer says which of the unit's learning outcomes a lesson introduces, reinforces or assesses. The gap view then shows, per unit, outcomes that are never
// taught, taught but never assessed, or assessed but never taught. Only trainers on the course (or the registry) can map; the lesson and outcome must belong to the same unit.
import { prisma } from "./prisma.js";
import { audit, fail, teachingCourse } from "./a35-kit.js";
import { coverageProblem, lessonGaps } from "./a38-cmp-rules.js";
export async function map(
  actor: { id: string; role: string },
  lessonId: string,
  learningOutcomeId: string,
  coverage: string,
) {
  const bad = coverageProblem(coverage);
  if (bad) return fail(400, bad);
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { module: { select: { courseId: true, course: { select: { unitId: true } } } } },
  });
  if (!l) return fail(404, "Lesson not found.");
  await teachingCourse(actor, l.module.courseId);
  const o = await prisma.learningOutcome.findUnique({
    where: { id: learningOutcomeId },
    select: { unitId: true },
  });
  if (!o) return fail(404, "Outcome not found.");
  if (o.unitId !== l.module.course.unitId)
    return fail(400, "That outcome belongs to a different unit.");
  const row = await prisma.lessonOutcomeMap.upsert({
    where: { lessonId_learningOutcomeId: { lessonId, learningOutcomeId } },
    create: { lessonId, learningOutcomeId, coverage },
    update: { coverage },
  });
  await audit(actor.id, "LESSON_OUTCOME_MAPPED", "LessonOutcomeMap", row.id, { coverage });
  return row;
}
export async function unmap(
  actor: { id: string; role: string },
  lessonId: string,
  learningOutcomeId: string,
) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { module: { select: { courseId: true } } },
  });
  if (!l) return fail(404, "Lesson not found.");
  await teachingCourse(actor, l.module.courseId);
  const r = await prisma.lessonOutcomeMap.deleteMany({ where: { lessonId, learningOutcomeId } });
  return r.count ? { unmapped: true } : fail(404, "Not mapped.");
}
export async function forLesson(actor: { id: string; role: string }, lessonId: string) {
  const l = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: { module: { select: { courseId: true, course: { select: { unitId: true } } } } },
  });
  if (!l) return fail(404, "Lesson not found.");
  await teachingCourse(actor, l.module.courseId);
  const [maps, outs] = await Promise.all([
    prisma.lessonOutcomeMap.findMany({ where: { lessonId }, take: 100 }),
    prisma.learningOutcome.findMany({
      where: { unitId: l.module.course.unitId },
      orderBy: { code: "asc" },
      take: 100,
    }),
  ]);
  return {
    mapped: maps.map((m) => ({
      ...m,
      outcome: outs.find((o) => o.id === m.learningOutcomeId)?.code,
    })),
    available: outs.map((o) => ({ id: o.id, code: o.code, description: o.description })),
  };
}
export async function unitGaps(actor: { id: string; role: string }, unitId: string) {
  const outs = await prisma.learningOutcome.findMany({
      where: { unitId },
      orderBy: { code: "asc" },
      take: 100,
    }),
    lessons = await prisma.lesson.findMany({
      where: { module: { course: { unitId } } },
      select: { id: true },
      take: 2000,
    });
  const maps = await prisma.lessonOutcomeMap.findMany({
    where: { lessonId: { in: lessons.map((l) => l.id) } },
    take: 5000,
  });
  return lessonGaps(
    outs.map((o) => o.id),
    maps,
  ).map((g) => ({ ...g, code: outs.find((o) => o.id === g.outcomeId)?.code }));
}
