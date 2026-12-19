// A38 CMP011 — outcome-to-learning-activity mapping. Links a learning outcome to the activities that serve it: a lesson, or an assessment. Staff see, per outcome, every activity that touches it, and per
// unit which assessments are not mapped to any outcome (so marks cannot be earned against nothing). Activities must belong to the same unit as the outcome.
import { prisma } from "./prisma.js";
import { audit, fail, teachingCourse } from "./a35-kit.js";
import { activityProblem } from "./a38-cmp-rules.js";
async function unitOfActivity(
  type: string,
  id: string,
): Promise<{ unitId: string; courseId: string } | null> {
  if (type === "lesson") {
    const l = await prisma.lesson.findUnique({
      where: { id },
      select: { module: { select: { courseId: true, course: { select: { unitId: true } } } } },
    });
    return l ? { unitId: l.module.course.unitId, courseId: l.module.courseId } : null;
  }
  const a = await prisma.assessment.findUnique({
    where: { id },
    select: { courseId: true, course: { select: { unitId: true } } },
  });
  return a ? { unitId: a.course.unitId, courseId: a.courseId } : null;
}
export async function map(
  actor: { id: string; role: string },
  activityType: string,
  activityId: string,
  learningOutcomeId: string,
) {
  const bad = activityProblem(activityType);
  if (bad) return fail(400, bad);
  const a = await unitOfActivity(activityType, activityId);
  if (!a) return fail(404, "Activity not found.");
  await teachingCourse(actor, a.courseId);
  const o = await prisma.learningOutcome.findUnique({
    where: { id: learningOutcomeId },
    select: { unitId: true },
  });
  if (!o) return fail(404, "Outcome not found.");
  if (o.unitId !== a.unitId) return fail(400, "That outcome belongs to a different unit.");
  const row = await prisma.activityOutcomeMap.upsert({
    where: {
      activityType_activityId_learningOutcomeId: { activityType, activityId, learningOutcomeId },
    },
    create: { activityType, activityId, learningOutcomeId },
    update: {},
  });
  await audit(actor.id, "ACTIVITY_OUTCOME_MAPPED", "ActivityOutcomeMap", row.id);
  return row;
}
export async function unmap(
  actor: { id: string; role: string },
  activityType: string,
  activityId: string,
  learningOutcomeId: string,
) {
  const a = await unitOfActivity(activityType, activityId);
  if (!a) return fail(404, "Activity not found.");
  await teachingCourse(actor, a.courseId);
  const r = await prisma.activityOutcomeMap.deleteMany({
    where: { activityType, activityId, learningOutcomeId },
  });
  return r.count ? { unmapped: true } : fail(404, "Not mapped.");
}
export async function forOutcome(learningOutcomeId: string) {
  const rows = await prisma.activityOutcomeMap.findMany({
    where: { learningOutcomeId },
    take: 200,
  });
  return {
    lessons: rows.filter((r) => r.activityType === "lesson").map((r) => r.activityId),
    assessments: rows.filter((r) => r.activityType === "assessment").map((r) => r.activityId),
  };
}
export async function unmappedAssessments(actor: { id: string; role: string }, unitId: string) {
  const courses = await prisma.course.findMany({
    where: { unitId },
    select: { id: true },
    take: 50,
  });
  for (const c of courses.slice(0, 1)) await teachingCourse(actor, c.id);
  const as = await prisma.assessment.findMany({
    where: { courseId: { in: courses.map((c) => c.id) } },
    select: { id: true, title: true },
    take: 500,
  });
  const maps = await prisma.activityOutcomeMap.findMany({
    where: { activityType: "assessment", activityId: { in: as.map((a) => a.id) } },
    select: { activityId: true },
    take: 3000,
  });
  const set = new Set(maps.map((m) => m.activityId));
  return as.filter((a) => !set.has(a.id));
}
