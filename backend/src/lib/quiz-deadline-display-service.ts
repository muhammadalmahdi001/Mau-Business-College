// A34 CAL004 — quiz deadline display: quizzes and CATs open to the learner with when they open and close, attempts used and left, and a state (not open / open / closing soon / closed / completed / attempts used); shown on the calendar as "closes" events.
import { prisma } from "./prisma.js";
import { quizDeadlineState } from "./a34-cal-rules.js";
import { myCourses } from "./a34-kit.js";

export async function quizDeadlines(userId: string, now = new Date()) {
  const { courses } = await myCourses(userId);
  const title = new Map(courses.map((c) => [c.courseId, c.title]));
  const as = await prisma.assessment.findMany({
    where: {
      courseId: { in: courses.map((c) => c.courseId) },
      isDraft: false,
      type: { in: ["FORMATIVE_QUIZ", "CAT"] },
      OR: [{ closesAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } }, { closesAt: null }],
    },
    select: {
      id: true,
      title: true,
      courseId: true,
      type: true,
      opensAt: true,
      closesAt: true,
      maxAttempts: true,
      durationMinutes: true,
    },
    orderBy: { closesAt: "asc" },
    take: 200,
  });
  const subs = await prisma.submission.groupBy({
    by: ["assessmentId"],
    where: { studentUserId: userId, assessmentId: { in: as.map((a) => a.id) } },
    _count: { _all: true },
  });
  const used = new Map(subs.map((s) => [s.assessmentId, s._count._all]));
  const rows = as.map((a) => {
    const n = used.get(a.id) ?? 0;
    const st = quizDeadlineState({
      closesAt: a.closesAt,
      opensAt: a.opensAt,
      now,
      attemptsUsed: n,
      maxAttempts: a.maxAttempts ?? null,
      taken: n > 0,
    });
    return {
      assessmentId: a.id,
      title: a.title,
      course: title.get(a.courseId) ?? "",
      type: a.type,
      opensAt: a.opensAt,
      closesAt: a.closesAt,
      durationMinutes: a.durationMinutes,
      attemptsUsed: n,
      attemptsLeft: a.maxAttempts ? Math.max(0, a.maxAttempts - n) : null,
      ...st,
    };
  });
  return {
    quizzes: rows,
    closingSoon: rows.filter((r) => r.state === "closing_soon").length,
    missed: rows.filter((r) => r.state === "closed").length,
  };
}
