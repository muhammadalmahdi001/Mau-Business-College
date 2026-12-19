// A34 STU011 — study planner: the learner's own blocks of study time, a suggestion engine that places time before assignment deadlines on the days and hour they prefer (STU038) without clashing, completion tracking and a weekly summary; plan blocks also create reminders when reminders are on.
import { prisma } from "./prisma.js";
import {
  DEFAULT_PREFS,
  planItemProblem,
  planSummary,
  suggestPlan,
  type Due,
} from "./a34-stu-rules.js";
import { audit, fail, myCourses } from "./a34-kit.js";
import { addReminder } from "./learning-reminder-service.js";

export async function prefsFor(userId: string) {
  const p = await prisma.studentPreference.findUnique({ where: { studentUserId: userId } });
  return p
    ? {
        language: p.language,
        pace: p.pace,
        format: p.format,
        studyDays: (p.studyDays as number[]) ?? DEFAULT_PREFS.studyDays,
        studyStartHour: p.studyStartHour ?? DEFAULT_PREFS.studyStartHour,
        dailyGoalMinutes: p.dailyGoalMinutes ?? DEFAULT_PREFS.dailyGoalMinutes,
        remindersOn: p.remindersOn,
      }
    : { ...DEFAULT_PREFS };
}
export async function addBlock(
  userId: string,
  input: { title: string; kind?: string; courseId?: string | null; startsAt: Date; endsAt: Date },
) {
  const others = await prisma.studyPlanItem.findMany({
    where: { studentUserId: userId, endsAt: { gt: new Date() }, doneAt: null },
    select: { startsAt: true, endsAt: true },
  });
  const bad = planItemProblem({
    title: input.title,
    kind: input.kind ?? "study",
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    now: new Date(),
    others,
  });
  if (bad) fail(400, bad);
  if (
    input.courseId &&
    !(await myCourses(userId)).courses.some((c) => c.courseId === input.courseId)
  )
    fail(404, "You're not enrolled in that course.");
  const row = await prisma.studyPlanItem.create({
    data: {
      studentUserId: userId,
      title: input.title.trim(),
      kind: input.kind ?? "study",
      courseId: input.courseId ?? null,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
    },
  });
  if ((await prefsFor(userId)).remindersOn)
    await addReminder(
      userId,
      {
        kind: "plan",
        title: input.title.trim(),
        remindAt: new Date(input.startsAt.getTime() - 15 * 60_000),
        refType: "StudyPlanItem",
        refId: row.id,
      },
      true,
    ).catch(() => undefined);
  return row;
}
export async function completeBlock(userId: string, id: string) {
  const i = await prisma.studyPlanItem.findUnique({ where: { id } });
  if (!i || i.studentUserId !== userId) return fail(404, "Block not found.");
  if (i.doneAt) fail(409, "Already done.");
  return prisma.studyPlanItem.update({ where: { id }, data: { doneAt: new Date() } });
}
export async function removeBlock(userId: string, id: string) {
  const i = await prisma.studyPlanItem.findUnique({ where: { id } });
  if (!i || i.studentUserId !== userId) return fail(404, "Block not found.");
  await prisma.$transaction([
    prisma.studyPlanItem.delete({ where: { id } }),
    prisma.learningReminder.updateMany({
      where: {
        studentUserId: userId,
        refType: "StudyPlanItem",
        refId: id,
        sentAt: null,
        cancelledAt: null,
      },
      data: { cancelledAt: new Date() },
    }),
  ]);
  return { removed: true };
}
export async function myPlan(userId: string, now = new Date()) {
  const items = await prisma.studyPlanItem.findMany({
    where: { studentUserId: userId, startsAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } },
    orderBy: { startsAt: "asc" },
    take: 300,
  });
  return { items, summary: planSummary(items, now) };
}
async function dueAssignments(userId: string): Promise<Due[]> {
  const { courses } = await myCourses(userId);
  const as = await prisma.assignment.findMany({
    where: {
      courseId: { in: courses.map((c) => c.courseId) },
      dueAt: { gt: new Date() },
      status: "PUBLISHED",
    },
    select: { id: true, title: true, courseId: true, dueAt: true, totalMarks: true },
    take: 200,
  });
  const subs = await prisma.submission.findMany({
    where: { studentUserId: userId, assignmentId: { in: as.map((a) => a.id) }, isDraft: false },
    select: { assignmentId: true },
  });
  const done = new Set(subs.map((s) => s.assignmentId));
  return as.map((a) => ({
    id: a.id,
    title: a.title,
    courseId: a.courseId,
    dueAt: a.dueAt,
    totalMarks: a.totalMarks,
    submitted: done.has(a.id),
  }));
}
/** Proposes blocks (not saved) before the learner's own deadlines, honouring study days and hour from their preferences. */
export async function suggest(userId: string) {
  const prefs = await prefsFor(userId);
  const existing = await prisma.studyPlanItem.findMany({
    where: { studentUserId: userId, endsAt: { gt: new Date() } },
    select: { startsAt: true, endsAt: true, sourceKey: true },
  });
  return {
    prefs: { studyDays: prefs.studyDays, startHour: prefs.studyStartHour },
    suggestions: suggestPlan(
      await dueAssignments(userId),
      { studyDays: prefs.studyDays, startHour: prefs.studyStartHour },
      existing,
      new Date(),
    ),
  };
}
/** Saves the suggestions in one go (idempotent: a source assignment is planned once). */
export async function acceptSuggestions(userId: string) {
  const s = await suggest(userId);
  const saved = [];
  for (const x of s.suggestions) {
    try {
      saved.push(
        await prisma.studyPlanItem.create({
          data: {
            studentUserId: userId,
            title: x.title,
            kind: "assignment",
            courseId: x.courseId,
            startsAt: x.startsAt,
            endsAt: x.endsAt,
            sourceKey: x.sourceKey,
          },
        }),
      );
    } catch {
      /* already planned */
    }
  }
  await audit(userId, "STUDY_PLAN_ACCEPTED", "StudyPlanItem", userId, { count: saved.length });
  return { saved: saved.length, items: saved };
}
