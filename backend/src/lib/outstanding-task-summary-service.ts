// A34 STU046 — outstanding-task summary: one ranked list of everything the learner still has to do — assignments due, exams and quizzes not yet taken, feedback to read, study blocks and reminders due today — with overdue / today / this week counts.
import { prisma } from "./prisma.js";
import { outstandingSummary, type Task } from "./a34-stu-rules.js";
import { myCourses } from "./a34-kit.js";
import { feedbackWaiting } from "./feedback-acknowledgement-service.js";

export async function outstandingTasks(userId: string, now = new Date()) {
  const { courses } = await myCourses(userId);
  const ids = courses.map((c) => c.courseId);
  const tasks: Task[] = [];
  const as = await prisma.assignment.findMany({
    where: {
      courseId: { in: ids },
      status: "PUBLISHED",
      dueAt: { gte: new Date(now.getTime() - 30 * 86_400_000) },
    },
    select: { id: true, title: true, courseId: true, dueAt: true },
    take: 300,
  });
  const subs = await prisma.submission.findMany({
    where: {
      studentUserId: userId,
      isDraft: false,
      OR: [{ assignmentId: { in: as.map((a) => a.id) } }],
    },
    select: { assignmentId: true },
  });
  const done = new Set(subs.map((s) => s.assignmentId));
  for (const a of as)
    if (!done.has(a.id))
      tasks.push({
        kind: "assignment",
        id: a.id,
        title: a.title,
        courseId: a.courseId,
        dueAt: a.dueAt,
      });
  const asm = await prisma.assessment.findMany({
    where: {
      courseId: { in: ids },
      isDraft: false,
      OR: [{ scheduledAt: { gte: now } }, { type: "FORMATIVE_QUIZ" }],
    },
    select: {
      id: true,
      title: true,
      courseId: true,
      type: true,
      scheduledAt: true,
      closesAt: true,
    },
    take: 300,
  });
  const taken = new Set(
    (
      await prisma.submission.findMany({
        where: { studentUserId: userId, assessmentId: { in: asm.map((a) => a.id) } },
        select: { assessmentId: true },
      })
    ).map((s) => s.assessmentId),
  );
  for (const a of asm)
    if (!taken.has(a.id) && (!a.closesAt || a.closesAt > now))
      tasks.push({
        kind: a.type === "FORMATIVE_QUIZ" ? "quiz" : "exam",
        id: a.id,
        title: a.title,
        courseId: a.courseId,
        dueAt: a.closesAt ?? a.scheduledAt,
      });
  for (const f of await feedbackWaiting(userId, now))
    tasks.push({ kind: "feedback", id: f.id, title: `Read feedback: ${f.title}`, dueAt: null });
  const plan = await prisma.studyPlanItem.findMany({
    where: {
      studentUserId: userId,
      doneAt: null,
      startsAt: {
        gte: new Date(now.getTime() - 86_400_000),
        lte: new Date(now.getTime() + 86_400_000),
      },
    },
    take: 20,
  });
  for (const p of plan)
    tasks.push({ kind: "plan", id: p.id, title: p.title, courseId: p.courseId, dueAt: p.startsAt });
  const rem = await prisma.learningReminder.findMany({
    where: {
      studentUserId: userId,
      cancelledAt: null,
      sentAt: null,
      remindAt: { lte: new Date(now.getTime() + 86_400_000) },
    },
    take: 20,
  });
  for (const r of rem)
    tasks.push({ kind: "reminder", id: r.id, title: r.title, dueAt: r.remindAt });
  const title = new Map(courses.map((c) => [c.courseId, c.title]));
  const sum = outstandingSummary(tasks, now);
  return {
    ...sum,
    tasks: sum.tasks.map((t) => ({
      ...t,
      course: t.courseId ? (title.get(t.courseId) ?? null) : null,
    })),
    top: sum.top.map((t) => ({
      ...t,
      course: t.courseId ? (title.get(t.courseId) ?? null) : null,
    })),
  };
}
