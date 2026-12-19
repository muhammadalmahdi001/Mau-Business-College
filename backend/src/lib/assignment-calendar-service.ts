// A34 STU012 — assignment calendar: every assignment due in the learner's courses (and quizzes/exams with dates), by week, marked submitted / graded / overdue, plus an .ics feed; includes the learner's own plan blocks for those assignments.
import { prisma } from "./prisma.js";
import { calendarIcs, mergeCalendar, type CalEvent } from "./a34-trn-rules.js";
import { myCourses } from "./a34-kit.js";

export async function assignmentCalendar(userId: string, from = new Date(), days = 45) {
  const to = new Date(from.getTime() + Math.min(180, Math.max(1, days)) * 86_400_000);
  const { courses } = await myCourses(userId);
  const ids = courses.map((c) => c.courseId);
  const title = new Map(courses.map((c) => [c.courseId, c.title]));
  const as = await prisma.assignment.findMany({
    where: {
      courseId: { in: ids },
      dueAt: { gte: new Date(from.getTime() - 14 * 86_400_000), lte: to },
      status: "PUBLISHED",
    },
    select: { id: true, title: true, courseId: true, dueAt: true, totalMarks: true },
    orderBy: { dueAt: "asc" },
    take: 300,
  });
  const subs = await prisma.submission.findMany({
    where: { studentUserId: userId, assignmentId: { in: as.map((a) => a.id) } },
    select: { assignmentId: true, isDraft: true, score: true, gradedAt: true },
  });
  const by = new Map(subs.map((s) => [s.assignmentId, s]));
  const rows = as
    .map((a) => {
      const s = by.get(a.id);
      const state =
        s && !s.isDraft
          ? s.gradedAt
            ? "graded"
            : "submitted"
          : s
            ? "draft"
            : a.dueAt < from
              ? "overdue"
              : "open";
      return {
        id: a.id,
        title: a.title,
        course: title.get(a.courseId) ?? "",
        dueAt: a.dueAt,
        totalMarks: a.totalMarks,
        state,
        score: s?.gradedAt ? s.score : null,
      };
    })
    .filter((r) => r.dueAt >= from || r.state === "overdue" || r.state === "draft");
  const plan = await prisma.studyPlanItem.findMany({
    where: {
      studentUserId: userId,
      sourceKey: { startsWith: "asg:" },
      startsAt: { gte: from, lte: to },
    },
    take: 200,
  });
  const byWeek = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = new Date(r.dueAt.getTime() - ((r.dueAt.getUTCDay() + 6) % 7) * 86_400_000)
      .toISOString()
      .slice(0, 10);
    byWeek.set(k, [...(byWeek.get(k) ?? []), r]);
  }
  return {
    from,
    to,
    counts: {
      open: rows.filter((r) => r.state === "open").length,
      overdue: rows.filter((r) => r.state === "overdue").length,
      draft: rows.filter((r) => r.state === "draft").length,
      submitted: rows.filter((r) => r.state === "submitted" || r.state === "graded").length,
    },
    weeks: [...byWeek]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([weekStarting, items]) => ({ weekStarting, items })),
    plannedBlocks: plan,
  };
}
export async function assignmentIcs(userId: string) {
  const c = await assignmentCalendar(userId, new Date(), 120);
  const events: CalEvent[] = c.weeks
    .flatMap((w) => w.items)
    .filter((i) => i.state === "open" || i.state === "draft")
    .map((i) => ({
      uid: `asg-${i.id}`,
      kind: "assignment" as const,
      title: `Due: ${i.title} (${i.course})`,
      startsAt: new Date(i.dueAt.getTime() - 3_600_000),
      endsAt: i.dueAt,
    }));
  return calendarIcs(mergeCalendar([events]).events, new Date(), "Assignment calendar");
}
