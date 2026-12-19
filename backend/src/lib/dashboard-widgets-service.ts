// A31 DASH015-021, 023-026, 029 — one service behind every student dashboard widget.
import { prisma } from "./prisma.js";
import * as R from "./dashboard-widgets-rules.js";
import { assignmentVisible } from "./dashboard-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

async function studentOf(userId: string) {
  const s = await prisma.student.findFirst({
    where: { userId },
    select: { id: true, programmeId: true },
  });
  if (!s) fail(403, "No student record for this account.");
  return s!;
}

export async function getPrefs(userId: string): Promise<R.Prefs> {
  const row = await prisma.dashboardPreference.findUnique({ where: { userId } });
  return row
    ? R.mergePrefs(
        {
          hidden: row.hidden,
          density: row.density as R.Prefs["density"],
          textScale: row.textScale as R.Prefs["textScale"],
        },
        {},
      )
    : R.DEFAULT_PREFS;
}

export async function savePrefs(
  userId: string,
  patch: { hidden?: string[]; density?: string; textScale?: string },
) {
  const bad = R.checkPrefs(patch);
  if (bad) fail(400, bad);
  const merged = R.mergePrefs(await getPrefs(userId), patch as Partial<R.Prefs>);
  await prisma.dashboardPreference.upsert({
    where: { userId },
    create: { userId, hidden: merged.hidden, density: merged.density, textScale: merged.textScale },
    update: { hidden: merged.hidden, density: merged.density, textScale: merged.textScale },
  });
  return merged;
}

export async function markAnnouncementRead(userId: string, announcementId: string) {
  await prisma.announcementRead.upsert({
    where: { userId_announcementId: { userId, announcementId } },
    create: { userId, announcementId },
    update: {},
  });
  return { ok: true };
}

export async function widgets(userId: string, now = new Date()) {
  const st = await studentOf(userId);
  const prefs = await getPrefs(userId);
  const enr = await prisma.enrollment.findMany({
    where: { studentId: st.id, status: "in_progress", courseId: { not: null } },
    select: { courseId: true, course: { select: { id: true, title: true } } },
  });
  const courses = enr.map((e) => e.course!).filter(Boolean);
  const courseIds = [...new Set(courses.map((c) => c.id))];
  const title = new Map(courses.map((c) => [c.id, c.title]));
  const hidden = new Set(prefs.hidden);
  const want = (k: string) => !hidden.has(k);

  const [live, anns, reads, subs, att, comps, recs, marks, asgs, done, lessons] = await Promise.all(
    [
      want("live") || want("deadlines")
        ? prisma.liveClassSession.findMany({
            where: {
              courseId: { in: courseIds },
              status: { in: ["SCHEDULED", "LIVE"] },
              scheduledAt: { gte: new Date(now.getTime() - 3 * 3_600_000) },
            },
            orderBy: { scheduledAt: "asc" },
            take: 20,
          })
        : [],
      want("announcements")
        ? prisma.courseAnnouncement.findMany({
            where: {
              courseId: { in: courseIds },
              status: "SENT",
              sentAt: { gte: new Date(now.getTime() - 14 * 86_400_000) },
            },
            orderBy: { sentAt: "desc" },
            take: 30,
          })
        : [],
      want("announcements")
        ? prisma.announcementRead.findMany({ where: { userId }, select: { announcementId: true } })
        : [],
      want("grading") || want("feedback")
        ? prisma.submission.findMany({
            where: { studentUserId: userId, assignmentId: { not: null } },
            include: { assignment: { select: { title: true } } },
            orderBy: { submittedAt: "desc" },
            take: 60,
          })
        : [],
      want("attendance")
        ? prisma.attendanceRecord.findMany({
            where: {
              studentId: st.id,
              sessionDate: { gte: new Date(now.getTime() - 30 * 86_400_000) },
            },
            select: { status: true, sessionDate: true, courseId: true },
          })
        : [],
      want("competency") ? prisma.competency.count({ where: { programmeId: st.programmeId } }) : 0,
      want("competency")
        ? prisma.competencyRecord.findMany({ where: { studentId: st.id }, select: { level: true } })
        : [],
      want("saved")
        ? prisma.lessonBookmark.findMany({
            where: { studentUserId: userId },
            orderBy: { createdAt: "desc" },
            take: 8,
          })
        : [],
      want("deadlines") || want("outstanding")
        ? prisma.assignment.findMany({
            where: { courseId: { in: courseIds } },
            select: {
              id: true,
              title: true,
              courseId: true,
              dueAt: true,
              status: true,
              releaseAt: true,
            },
            orderBy: { dueAt: "asc" },
            take: 100,
          })
        : [],
      want("recommended")
        ? prisma.lessonProgress.findMany({
            where: { studentId: st.id },
            select: { lessonId: true },
          })
        : [],
      want("recommended")
        ? prisma.lesson.findMany({
            where: { isPublished: true, module: { courseId: { in: courseIds } } },
            select: {
              id: true,
              title: true,
              order: true,
              module: { select: { order: true, courseId: true } },
            },
            take: 400,
          })
        : [],
    ],
  );

  const visibleAsg = asgs.filter((a) => assignmentVisible(a, now));
  const handedIn = new Set(
    subs.filter((s) => !s.isDraft && s.assignmentId).map((s) => s.assignmentId!),
  );
  const subRows: R.Sub[] = subs.map((s) => ({
    id: s.id,
    title: s.assignment?.title ?? "Assignment",
    submittedAt: s.submittedAt,
    graded: s.gradedAt != null,
    feedback: s.feedback,
    gradedAt: s.gradedAt,
    isDraft: s.isDraft,
  }));
  const liveRows: R.Live[] = live.map((l) => ({
    id: l.id,
    title: l.title,
    courseTitle: title.get(l.courseId) ?? "",
    scheduledAt: l.scheduledAt,
    durationMinutes: l.durationMinutes,
    status: l.status,
  }));
  const bmCourses = new Map(courses.map((c) => [c.id, c.title]));
  const bmLessons = marks.length
    ? await prisma.lesson.findMany({
        where: { id: { in: marks.map((m) => m.lessonId) } },
        select: { id: true, title: true },
      })
    : [];
  const lt = new Map(bmLessons.map((l) => [l.id, l.title]));

  const out = {
    prefs,
    live: want("live") ? R.upcomingLive(liveRows, now) : null,
    announcements: want("announcements")
      ? R.recentAnnouncements(
          anns.map((a) => ({
            id: a.id,
            title: a.title,
            courseTitle: title.get(a.courseId) ?? "",
            importance: a.importance,
            sentAt: a.sentAt,
            status: a.status,
          })),
          new Set(reads.map((r) => r.announcementId)),
          now,
        )
      : null,
    grading: want("grading") ? R.pendingGradingWithAge(subRows, now) : null,
    feedback: want("feedback") ? R.recentFeedback(subRows, now) : null,
    attendance: want("attendance")
      ? R.attendanceSummary(
          att.map((a) => ({
            courseTitle: title.get(a.courseId) ?? "Course",
            status: a.status,
            at: a.sessionDate,
          })),
          now,
        )
      : null,
    competency: want("competency")
      ? R.competencySummary(comps as number, recs as { level: string }[])
      : null,
    shortcuts: want("shortcuts") ? R.resourceShortcuts(courseIds.length > 0) : null,
    saved: want("saved")
      ? R.savedItems(
          marks.map((m) => ({
            lessonId: m.lessonId,
            title: lt.get(m.lessonId) ?? "Lesson",
            courseId: m.courseId,
            courseTitle: bmCourses.get(m.courseId) ?? "",
          })),
        )
      : null,
    recommended: want("recommended")
      ? R.recommendedNext(
          (
            lessons as {
              id: string;
              title: string;
              order: number;
              module: { order: number; courseId: string };
            }[]
          ).map((l) => ({
            id: l.id,
            title: l.title,
            courseId: l.module.courseId,
            courseTitle: title.get(l.module.courseId) ?? "",
            moduleOrder: l.module.order,
            order: l.order,
          })),
          new Set((done as { lessonId: string }[]).map((d) => d.lessonId)),
        )
      : null,
    deadlines: want("deadlines")
      ? R.deadlines(
          [
            ...visibleAsg
              .filter((a) => !handedIn.has(a.id))
              .map((a) => ({ kind: "assignment" as const, id: a.id, title: a.title, at: a.dueAt })),
            ...liveRows.map((l) => ({
              kind: "live" as const,
              id: l.id,
              title: l.title,
              at: l.scheduledAt,
            })),
          ],
          now,
        )
      : null,
    outstanding: want("outstanding")
      ? R.outstanding(
          visibleAsg.map((a) => ({
            id: a.id,
            title: a.title,
            courseTitle: title.get(a.courseId) ?? "",
            dueAt: a.dueAt,
          })),
          handedIn,
          now,
        )
      : null,
  };
  return out;
}
