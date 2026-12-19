// A25 (DASH027 / ANA014 / ANA015 / AI035) — at-risk list and alerts for staff. Rules live in at-risk-rules.ts.
// Scope (trap 11): a trainer's list covers only courses they lead or co-teach; oversight roles see every live course;
// everyone else is refused. Learners on a GROUP-mode assignment are not judged by it (group hand-ins are not per student).
import { prisma } from "./prisma.js";
import { getSetting } from "./settings.js";
import { courseRoster } from "./enrolment-service-db.js";
import { teachingCourseFilter, trainerIdForUser, type Actor } from "./course-access.js";
import { notifyOnce } from "./reminder-jobs.js";
import {
  alertMessage,
  clampThresholds,
  evaluateLearner,
  latestDate,
  mayViewRiskAlerts,
  riskCounts,
  riskScopeCourseIds,
  sortRisk,
  type RiskCounts,
  type RiskRow,
  type RiskThresholds,
} from "./at-risk-rules.js";

export const MAX_COURSES = 100;
export const MAX_LEARNERS_PER_COURSE = 100;
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

export async function currentThresholds(): Promise<RiskThresholds> {
  return clampThresholds(await getSetting("risk.thresholds"));
}

type CourseRef = { id: string; title: string };
async function scopedCourses(actor: Actor, onlyCourseId?: string): Promise<CourseRef[]> {
  if (!mayViewRiskAlerts(actor.role))
    throw fail(403, "At-risk alerts are for teaching and course oversight staff.");
  let live: CourseRef[];
  let taught: string[] = [];
  if (actor.role === "TRAINER") {
    const trainerId = await trainerIdForUser(actor.id);
    live = trainerId
      ? await prisma.course.findMany({
          where: { archivedAt: null, ...teachingCourseFilter(trainerId) },
          select: { id: true, title: true },
          orderBy: { title: "asc" },
        })
      : [];
    taught = live.map((c) => c.id);
  } else {
    live = await prisma.course.findMany({
      where: { archivedAt: null },
      select: { id: true, title: true },
      orderBy: { title: "asc" },
    });
  }
  const ids = new Set(
    riskScopeCourseIds(
      actor.role,
      taught,
      live.map((c) => c.id),
    ),
  );
  const out = live.filter((c) => ids.has(c.id) && (!onlyCourseId || c.id === onlyCourseId));
  if (onlyCourseId && !out.length) throw fail(403, "You don't teach this course.");
  return out;
}

/** Every at-risk learner of one course, worst first. Reads only: roster, last login, lesson activity, published individual assignments. */
export async function riskForCourse(
  course: CourseRef,
  t: RiskThresholds,
  now = new Date(),
): Promise<RiskRow[]> {
  const roster = await courseRoster(course.id, false);
  const people = (roster?.rows ?? []).filter((p): p is typeof p & { userId: string } => !!p.userId); // a row with no user cannot log in or hand in
  if (!people.length) return [];
  const studentIds = people.map((p) => p.studentId);
  const userIds = people.map((p) => p.userId);
  const inCourse = { lesson: { module: { courseId: course.id } } };
  const [users, progress, timeLogs, assignments] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, lastLoginAt: true },
    }),
    prisma.lessonProgress.groupBy({
      by: ["studentId"],
      where: { studentId: { in: studentIds }, ...inCourse },
      _max: { completedAt: true },
    }),
    prisma.lessonTimeLog.groupBy({
      by: ["studentId"],
      where: { studentId: { in: studentIds }, ...inCourse },
      _max: { loggedAt: true },
    }),
    prisma.assignment.findMany({
      where: { courseId: course.id, status: "PUBLISHED", mode: "INDIVIDUAL" },
      select: {
        id: true,
        title: true,
        dueAt: true,
        releaseAt: true,
        status: true,
        submissions: { where: { isDraft: false }, select: { studentUserId: true } },
      },
    }),
  ]);
  const ext = assignments.length
    ? await prisma.assignmentExtension.findMany({
        where: {
          assignmentId: { in: assignments.map((a) => a.id) },
          status: "APPROVED",
          grantedDueAt: { not: null },
        },
        select: { assignmentId: true, studentUserId: true, grantedDueAt: true },
      })
    : [];
  const login = new Map(users.map((u) => [u.id, u.lastLoginAt]));
  const prog = new Map(progress.map((p) => [p.studentId, p._max.completedAt]));
  const time = new Map(timeLogs.map((p) => [p.studentId, p._max.loggedAt]));
  const handed = new Map<string, Set<string>>();
  for (const a of assignments)
    for (const s of a.submissions) {
      if (!handed.has(s.studentUserId)) handed.set(s.studentUserId, new Set());
      handed.get(s.studentUserId)!.add(a.id);
    }
  const extended = new Map<string, Map<string, Date>>();
  for (const e of ext) {
    if (!extended.has(e.studentUserId)) extended.set(e.studentUserId, new Map());
    extended.get(e.studentUserId)!.set(e.assignmentId, e.grantedDueAt!);
  }
  const rows: RiskRow[] = [];
  for (const p of people) {
    const row = evaluateLearner({
      student: {
        studentId: p.studentId,
        fullName: p.fullName,
        studentNumber: p.studentNumber ?? null,
        enrolledAt: p.createdAt ? new Date(p.createdAt) : null,
      },
      lastActive: latestDate(login.get(p.userId), prog.get(p.studentId), time.get(p.studentId)),
      assignments,
      handedIn: handed.get(p.userId) ?? new Set(),
      extended: extended.get(p.userId),
      now,
      t,
    });
    if (row) rows.push(row);
  }
  return sortRisk(rows);
}

export type CourseRisk = {
  courseId: string;
  courseTitle: string;
  counts: RiskCounts;
  learners: RiskRow[];
  truncated: boolean;
};
export async function riskOverview(
  actor: Actor,
  opts: { courseId?: string } = {},
): Promise<{
  thresholds: RiskThresholds;
  courses: CourseRisk[];
  totals: RiskCounts;
  coursesTruncated: boolean;
}> {
  const t = await currentThresholds();
  const all = await scopedCourses(actor, opts.courseId);
  const courses = all.slice(0, MAX_COURSES);
  const now = new Date();
  const out: CourseRisk[] = [];
  for (const c of courses) {
    const learners = await riskForCourse(c, t, now);
    out.push({
      courseId: c.id,
      courseTitle: c.title,
      counts: riskCounts(learners),
      learners: learners.slice(0, MAX_LEARNERS_PER_COURSE),
      truncated: learners.length > MAX_LEARNERS_PER_COURSE,
    });
  }
  const shown = out.filter((c) => c.counts.learners > 0);
  const totals: RiskCounts = shown.reduce(
    (a, c) => ({
      learners: a.learners + c.counts.learners,
      missingWork: a.missingWork + c.counts.missingWork,
      inactive: a.inactive + c.counts.inactive,
      both: a.both + c.counts.both,
    }),
    { learners: 0, missingWork: 0, inactive: 0, both: 0 },
  );
  return { thresholds: t, courses: shown, totals, coursesTruncated: all.length > MAX_COURSES };
}

/** One in-app alert per teaching staff member per course that has at-risk learners (counts only, no names). Re-sent at most every 3 days. */
export async function sendRiskAlerts(courseIds?: string[]) {
  const t = await currentThresholds();
  const courses = await prisma.course.findMany({
    where: { archivedAt: null, ...(courseIds ? { id: { in: courseIds } } : {}) },
    select: {
      id: true,
      title: true,
      trainer: { select: { userId: true } },
      coTrainers: {
        where: { role: { in: ["CO_TRAINER", "ASSISTANT"] } },
        select: { trainer: { select: { userId: true } } },
      },
    },
    take: 1000,
  });
  const items: { userId: string; title: string; body: string }[] = [];
  let withRisk = 0;
  const now = new Date();
  for (const c of courses) {
    const counts = riskCounts(await riskForCourse(c, t, now));
    const msg = alertMessage(c.title, counts, t);
    if (!msg) continue;
    withRisk++;
    const staff = new Set<string>([
      ...(c.trainer ? [c.trainer.userId] : []),
      ...c.coTrainers.map((x) => x.trainer.userId),
    ]);
    for (const userId of staff) items.push({ userId, ...msg });
  }
  return {
    courses: courses.length,
    coursesWithRisk: withRisk,
    candidates: items.length,
    ...(await notifyOnce(items, "at-risk", 3)),
  };
}
