// A41 WEL004 — time-management resources plus a real weekly planner: the learner's assignments due in the next 14 days (not yet handed in) become study blocks counted back from each deadline, heavier marks get more blocks, and an overloaded day is flagged.
import { prisma } from "./prisma.js";
import * as kit from "./wellbeing-resource-kit.js";
import { planWeek, rankForStudent } from "./a41-wel-rules.js";
import { mustBeStudent, scopeOf, addDays, type Actor } from "./a41-kit.js";
export const publish = (actor: Actor, o: Parameters<typeof kit.create>[2]) =>
  kit.create(actor, "time_management", o);
export async function forMe(actor: Actor) {
  const rows = await kit.listKind("time_management", kit.audiencesFor(actor.role));
  return rankForStudent(rows, actor.role === "STUDENT" ? await kit.openCategories(actor.id) : []);
}
export async function weeklyPlan(actor: Actor, now = new Date()) {
  await mustBeStudent(actor);
  const scope = await scopeOf(actor);
  if (!scope.courseIds.length)
    return {
      days: [],
      totalMinutes: 0,
      overloaded: [],
      note: "You are not enrolled in any course yet.",
    };
  const due = await prisma.assignment.findMany({
    where: {
      courseId: { in: scope.courseIds },
      status: "PUBLISHED",
      dueAt: { gte: now, lte: addDays(now, 14) },
    },
    select: {
      id: true,
      title: true,
      dueAt: true,
      totalMarks: true,
      course: { select: { title: true } },
    },
    take: 100,
  });
  const done = new Set(
    (
      await prisma.submission.findMany({
        where: {
          studentUserId: actor.id,
          assignmentId: { in: due.map((d) => d.id) },
          isDraft: false,
        },
        select: { assignmentId: true },
        take: 200,
      })
    ).map((s) => s.assignmentId),
  );
  const plan = planWeek(
    due
      .filter((d) => !done.has(d.id))
      .map((d) => ({
        title: d.title,
        dueAt: d.dueAt,
        courseTitle: d.course.title,
        marks: d.totalMarks,
      })),
    now,
  );
  return {
    ...plan,
    note: plan.totalMinutes
      ? undefined
      : "Nothing is due in the next two weeks that you have not handed in.",
  };
}
