// A14 (CAL002/003/005/024) — loads everything on a student's calendar for the courses they can open (the same course
// scope as "My courses"), for the agenda screen and the .ics export.
import { prisma } from "./prisma.js";
import { loadStudentAssessments } from "./student-assessment-scope-db.js";
import { buildExamCalendar } from "./student-assessment-scope.js";
import { buildAgenda, type AgendaInput } from "./calendar-agenda.js";

export async function loadAgendaInput(
  student: { id: string; userId: string },
  now = new Date(),
): Promise<AgendaInput> {
  const { scope, assessments } = await loadStudentAssessments(student.id);
  const courseIds = scope.map((c) => c.courseId);
  const title = new Map(scope.map((c) => [c.courseId, c.title]));
  if (courseIds.length === 0) {
    return {
      timetable: [],
      assignments: [],
      exams: [],
      liveClasses: [],
      academic: await academic(now),
    };
  }
  const since = new Date(now.getTime() - 86_400_000);
  const [entries, asgs, subs, attempts, live, acad] = await Promise.all([
    prisma.timetableEntry.findMany({ where: { courseId: { in: courseIds } } }),
    prisma.assignment.findMany({
      where: {
        courseId: { in: courseIds },
        status: "PUBLISHED",
        dueAt: { gte: since },
        OR: [{ releaseAt: null }, { releaseAt: { lte: now } }],
      },
      include: { extensions: { where: { studentUserId: student.userId, status: "APPROVED" } } },
    }),
    prisma.submission.findMany({
      where: { studentUserId: student.userId, isDraft: false, assignmentId: { not: null } },
      select: { assignmentId: true },
    }),
    prisma.submission.findMany({
      where: { studentUserId: student.userId, assessmentId: { in: assessments.map((a) => a.id) } },
      select: { assessmentId: true },
    }),
    prisma.liveClassSession.findMany({
      where: {
        courseId: { in: courseIds },
        status: { in: ["SCHEDULED", "LIVE"] },
        scheduledAt: { gte: new Date(now.getTime() - 6 * 3_600_000) },
      },
      orderBy: { scheduledAt: "asc" },
      take: 100,
    }),
    academic(now),
  ]);
  const handedIn = new Set(subs.map((s) => s.assignmentId!));
  const attempted = new Set(attempts.map((x) => x.assessmentId!).filter(Boolean));
  return {
    timetable: entries.map((e) => ({ ...e, courseTitle: title.get(e.courseId) ?? "Course" })),
    // An approved extension moves this student's own due date.
    assignments: asgs.map((a) => ({
      id: a.id,
      title: a.title,
      courseTitle: title.get(a.courseId) ?? "Course",
      dueAt: a.extensions[0]?.grantedDueAt ?? a.dueAt,
      submitted: handedIn.has(a.id),
    })),
    exams: buildExamCalendar(assessments, attempted, now).map((x) => ({
      assessmentId: x.assessmentId,
      title: x.title,
      courseTitle: x.courseTitle,
      startsAt: x.startsAt,
      endsAt: x.endsAt,
      status: x.status,
    })),
    liveClasses: live.map((l) => ({
      id: l.id,
      title: l.title,
      courseTitle: title.get(l.courseId) ?? "Course",
      scheduledAt: l.scheduledAt,
      durationMinutes: l.durationMinutes,
      status: l.status,
    })),
    academic: acad,
  };
}

function academic(now: Date) {
  return prisma.academicCalendarEvent.findMany({
    where: { endDate: { gte: new Date(now.getTime() - 86_400_000) } },
    orderBy: { startDate: "asc" },
    take: 100,
  });
}

export async function loadStudentAgenda(
  student: { id: string; userId: string },
  days = 30,
  now = new Date(),
) {
  return buildAgenda(await loadAgendaInput(student, now), now, days);
}
