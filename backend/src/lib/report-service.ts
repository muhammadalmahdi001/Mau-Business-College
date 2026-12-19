// A17 — loads the rows for one course report, hands them to the pure rules in report-rules.ts, and applies access
// and anonymisation. Used by routes/course-reports.ts (screen + CSV), by saved report templates and by the scheduler.
import { prisma } from "./prisma.js";
import { canViewCourseAsStaff } from "./course-access.js";
import { courseRoster } from "./enrolment-service-db.js";
import { aggregateAttempts, type GradingMethod } from "./quiz-engine.js";
import { buildGradebook } from "./gradebook-service.js";
import { LOW_ATTENDANCE_THRESHOLD, attendanceRate } from "./attendance-rules.js";
import { atRiskFlags } from "./trainer-insights.js";
import { buildLessonStats } from "./lesson-analytics.js";
import { PASS_MARK_PERCENT } from "./grade-scale.js";
import { objectsToCsv, csvFileName } from "./csv-export.js";
import {
  anonymise,
  assignmentSubmissions,
  atRiskReport,
  attendanceReport,
  competencyReport,
  completionReport,
  courseProgress,
  enrolmentReport,
  gradeDistribution,
  inactivity,
  interventionReport,
  learningDifficulty,
  mayRunCourseReports,
  maySeeSensitive,
  missingWork,
  quizPerformance,
  reportDef,
  SENSITIVE_KEYS,
  trainerActivity,
  MAX_ROWS,
  type CourseReportKey,
  type Person,
  type ReportOut,
  type RiskSignal,
} from "./report-rules.js";

export type Actor = { id: string; role: string };
export type RunOptions = { anonymise?: boolean; days?: number | null; now?: Date };
export type RunResult =
  | {
      ok: true;
      key: CourseReportKey;
      label: string;
      courseTitle: string;
      anonymised: boolean;
      truncated: boolean;
      generatedAt: string;
      classSize: number;
      out: ReportOut;
      fileName: string;
    }
  | { ok: false; status: number; message: string };

const DAY = 86_400_000;

/** Who may run this report on this course. Returns an error reply, or null when allowed. */
export async function reportAccessProblem(
  actor: Actor,
  courseId: string,
  key: CourseReportKey,
): Promise<{ status: number; message: string } | null> {
  if (!mayRunCourseReports(actor.role))
    return { status: 403, message: "Your role cannot run course reports." };
  if (!(await canViewCourseAsStaff(actor, courseId)))
    return { status: 404, message: "Course not found." }; // do not reveal that it exists
  if (SENSITIVE_KEYS.includes(key) && !maySeeSensitive(actor.role))
    return {
      status: 403,
      message:
        "This report names learners who need support; it is limited to the teaching team and academic leadership.",
    };
  return null;
}

export async function runCourseReport(
  actor: Actor,
  courseId: string,
  key: CourseReportKey,
  opts: RunOptions = {},
): Promise<RunResult> {
  const def = reportDef(key);
  if (!def) return { ok: false, status: 404, message: "Unknown report." };
  const denied = await reportAccessProblem(actor, courseId, key);
  if (denied) return { ok: false, ...denied };
  const now = opts.now ?? new Date();

  const roster = await courseRoster(courseId, true);
  if (!roster) return { ok: false, status: 404, message: "Course not found." };
  const everyone = roster.rows;
  const live: Person[] = everyone
    .filter((r) => r.status !== "withdrawn")
    .map((r) => ({
      studentId: r.studentId,
      userId: r.userId ?? "",
      fullName: r.fullName,
      studentNumber: r.studentNumber,
    }));

  let out: ReportOut;
  switch (key) {
    case "enrolment":
    case "course-completion": {
      const unit = await prisma.course.findUnique({
        where: { id: courseId },
        select: { unitId: true },
      });
      const grades = await prisma.enrollment.findMany({
        where: {
          unitId: unit!.unitId,
          studentId: { in: everyone.map((r) => r.studentId) },
          OR: [{ courseId }, { courseId: null }],
        },
        select: { studentId: true, finalGrade: true },
      });
      const fg = new Map(grades.map((g) => [g.studentId, g.finalGrade]));
      const people = everyone.map((r) => ({
        studentId: r.studentId,
        userId: r.userId ?? "",
        fullName: r.fullName,
        studentNumber: r.studentNumber,
        status: r.status,
        semester: r.semester,
        finalGrade: fg.get(r.studentId) ?? null,
      }));
      out = key === "enrolment" ? enrolmentReport({ people }) : completionReport({ people });
      break;
    }
    case "course-progress": {
      const lessons = await prisma.lesson.findMany({
        where: { module: { courseId } },
        select: { id: true, title: true, isPublished: true },
      });
      const ids = lessons.map((l) => l.id),
        sids = live.map((p) => p.studentId);
      const [completed, time, users] = await Promise.all([
        prisma.lessonProgress.findMany({
          where: { lessonId: { in: ids }, studentId: { in: sids } },
          select: { studentId: true, lessonId: true },
        }),
        prisma.lessonTimeLog.findMany({
          where: {
            lessonId: { in: ids },
            studentId: { in: sids },
            loggedAt: { gte: new Date(now.getTime() - (opts.days ?? 30) * DAY) },
          },
          select: { studentId: true, seconds: true, loggedAt: true },
        }),
        prisma.user.findMany({
          where: { id: { in: live.map((p) => p.userId) } },
          select: { id: true, lastLoginAt: true },
        }),
      ]);
      out = courseProgress({
        people: live,
        lessons: lessons.map((l) => ({ id: l.id, title: l.title, published: l.isPublished })),
        completed,
        seconds: time.map((t) => ({ studentId: t.studentId, seconds: t.seconds, at: t.loggedAt })),
        lastLogin: new Map(users.map((u) => [u.id, u.lastLoginAt])),
        now,
        windowDays: opts.days ?? 30,
      });
      break;
    }
    case "assignment-submissions":
    case "missing-work": {
      const assignments = await prisma.assignment.findMany({
        where: { courseId },
        select: { id: true, title: true, dueAt: true, totalMarks: true, status: true },
      });
      const subs = await prisma.submission.findMany({
        where: {
          assignmentId: { in: assignments.map((a) => a.id) },
          isDraft: false,
          studentUserId: { in: live.map((p) => p.userId) },
        },
        select: {
          assignmentId: true,
          studentUserId: true,
          isLate: true,
          score: true,
          submittedAt: true,
        },
      });
      if (key === "assignment-submissions") {
        out = assignmentSubmissions({
          assignments,
          submissions: subs.map((s) => ({
            assignmentId: s.assignmentId!,
            userId: s.studentUserId,
            isLate: s.isLate,
            score: s.score,
            submittedAt: s.submittedAt,
          })),
          liveUserIds: live.map((p) => p.userId),
          now,
        });
      } else {
        const ext = await prisma.assignmentExtension.findMany({
          where: {
            assignmentId: { in: assignments.map((a) => a.id) },
            status: "APPROVED",
            grantedDueAt: { not: null },
          },
          select: { assignmentId: true, studentUserId: true, grantedDueAt: true },
        });
        out = missingWork({
          people: live,
          assignments,
          handedIn: subs.map((s) => ({ assignmentId: s.assignmentId!, userId: s.studentUserId })),
          extensions: ext.map((e) => ({
            assignmentId: e.assignmentId,
            userId: e.studentUserId,
            newDueAt: e.grantedDueAt!,
          })),
          now,
        });
      }
      break;
    }
    case "quiz-performance":
    case "learning-difficulty":
    case "grade-distribution": {
      if (key === "grade-distribution") {
        const gb = await buildGradebook(courseId);
        const liveIds = new Set(live.map((p) => p.userId));
        out = gradeDistribution(
          (gb?.rows ?? [])
            .filter((r) => liveIds.has(r.studentUserId) && r.overall.percent !== null)
            .map((r) => r.overall.percent as number),
        );
        break;
      }
      const assessments = await prisma.assessment.findMany({
        where: { courseId, isDraft: false },
        select: {
          id: true,
          title: true,
          totalMarks: true,
          passMarkPercent: true,
          scheduledAt: true,
          opensAt: true,
          gradingMethod: true,
          submissions: {
            where: { studentUserId: { in: live.map((p) => p.userId) } },
            select: { studentUserId: true, score: true, submittedAt: true },
          },
        },
      });
      const rows = assessments.map((a) => {
        const per = new Map<string, { score: number | null; submittedAt: Date }[]>();
        for (const s of a.submissions)
          per.set(s.studentUserId, [
            ...(per.get(s.studentUserId) ?? []),
            { score: s.score, submittedAt: s.submittedAt },
          ]);
        const scores = [...per.values()]
          .map((list) => aggregateAttempts(list, a.gradingMethod as GradingMethod))
          .filter((v): v is number => v !== null);
        return {
          id: a.id,
          title: a.title,
          totalMarks: a.totalMarks,
          passMark: a.passMarkPercent,
          at: a.opensAt ?? a.scheduledAt,
          scores,
        };
      });
      if (key === "quiz-performance") {
        out = quizPerformance({ assessments: rows });
        break;
      }
      const lessons = await prisma.lesson.findMany({
        where: { module: { courseId }, isPublished: true },
        select: { id: true, title: true, module: { select: { title: true } } },
      });
      const [views, done, time] = await Promise.all([
        prisma.lessonView.findMany({
          where: { courseId, lessonId: { in: lessons.map((l) => l.id) } },
          select: { lessonId: true, userId: true },
        }),
        prisma.lessonProgress.findMany({
          where: { lessonId: { in: lessons.map((l) => l.id) } },
          select: { lessonId: true, studentId: true },
        }),
        prisma.lessonTimeLog.groupBy({
          by: ["lessonId", "studentId"],
          where: { lessonId: { in: lessons.map((l) => l.id) } },
          _sum: { seconds: true },
        }),
      ]);
      const stats = buildLessonStats(
        lessons.map((l) => ({
          id: l.id,
          title: l.title,
          moduleTitle: l.module.title,
          published: true,
        })),
        views,
        done,
        time.map((t) => ({
          lessonId: t.lessonId,
          studentId: t.studentId,
          seconds: t._sum.seconds ?? 0,
        })),
        {
          studentIds: new Set(live.map((p) => p.studentId)),
          userIds: new Set(live.map((p) => p.userId)),
        },
        new Map(live.map((p) => [p.studentId, p.userId])),
      );
      out = learningDifficulty({
        lessons: stats.map((s) => ({
          title: s.title,
          opened: Math.max(s.uniqueViewers, s.completions),
          completed: s.completions,
        })),
        assessments: rows.map((r) => ({
          title: r.title,
          marked: r.scores.length,
          passRate: r.scores.length
            ? Math.round(
                (r.scores.filter(
                  (s) => (s / Math.max(1, r.totalMarks)) * 100 >= (r.passMark ?? PASS_MARK_PERCENT),
                ).length /
                  r.scores.length) *
                  1000,
              ) / 10
            : null,
        })),
      });
      break;
    }
    case "attendance": {
      const rows = await prisma.attendanceRecord.findMany({
        where: { courseId, studentId: { in: live.map((p) => p.studentId) } },
        select: { studentId: true, sessionDate: true, status: true, present: true },
      });
      out = attendanceReport({ people: live, rows });
      break;
    }
    case "inactivity": {
      const [users, last] = await Promise.all([
        prisma.user.findMany({
          where: { id: { in: live.map((p) => p.userId) } },
          select: { id: true, lastLoginAt: true },
        }),
        prisma.lessonTimeLog.groupBy({
          by: ["studentId"],
          where: {
            studentId: { in: live.map((p) => p.studentId) },
            lesson: { module: { courseId } },
          },
          _max: { loggedAt: true },
        }),
      ]);
      out = inactivity({
        people: live,
        lastLogin: new Map(users.map((u) => [u.id, u.lastLoginAt])),
        lastLesson: new Map(last.map((l) => [l.studentId, l._max.loggedAt])),
        now,
      });
      break;
    }
    case "at-risk": {
      const [users, assignments, attendance, assessments] = await Promise.all([
        prisma.user.findMany({
          where: { id: { in: live.map((p) => p.userId) } },
          select: { id: true, lastLoginAt: true },
        }),
        prisma.assignment.findMany({
          where: { courseId },
          select: {
            title: true,
            dueAt: true,
            status: true,
            submissions: { where: { isDraft: false }, select: { studentUserId: true } },
          },
        }),
        prisma.attendanceRecord.findMany({
          where: { courseId, studentId: { in: live.map((p) => p.studentId) } },
          select: { studentId: true, status: true, present: true },
        }),
        prisma.assessment.findMany({
          where: { courseId, isDraft: false },
          select: {
            totalMarks: true,
            submissions: {
              where: { score: { not: null } },
              select: { studentUserId: true, score: true, gradedAt: true, submittedAt: true },
            },
          },
        }),
      ]);
      const login = new Map(users.map((u) => [u.id, u.lastLoginAt]));
      const flags = atRiskFlags(
        live.map((p) => ({
          studentId: p.studentId,
          userId: p.userId,
          fullName: p.fullName,
          lastLoginAt: login.get(p.userId) ?? null,
        })),
        assignments.map((a) => ({
          title: a.title,
          dueAt: a.dueAt,
          status: a.status,
          submittedBy: new Set(a.submissions.map((s) => s.studentUserId)),
        })),
        assessments.map((a) => ({
          totalMarks: a.totalMarks,
          scored: a.submissions.map((s) => ({
            userId: s.studentUserId,
            score: s.score as number,
            at: s.gradedAt ?? s.submittedAt,
          })),
        })),
        now,
      );
      const map: Record<string, RiskSignal> = {
        no_login: "inactive",
        missed_deadline: "missing_work",
        score_dropping: "score_dropping",
      };
      const signals = flags.map((f) => ({
        studentId: f.studentId,
        signal: map[f.signal],
        detail: f.detail,
      }));
      for (const p of live) {
        const r = attendanceRate(attendance.filter((a) => a.studentId === p.studentId));
        if (r.rate !== null && r.rate < LOW_ATTENDANCE_THRESHOLD)
          signals.push({
            studentId: p.studentId,
            signal: "low_attendance",
            detail: `Attendance ${r.rate}%`,
          });
      }
      out = atRiskReport({ people: live, signals });
      break;
    }
    case "competency": {
      const course = await prisma.course.findUnique({
        where: { id: courseId },
        select: { unitId: true },
      });
      const mapped = await prisma.unitCompetency.findMany({
        where: { unitId: course!.unitId },
        select: { competency: { select: { id: true, name: true } } },
      });
      const recs = await prisma.competencyRecord.findMany({
        where: {
          studentId: { in: live.map((p) => p.studentId) },
          competencyId: { in: mapped.map((m) => m.competency.id) },
        },
        select: { studentId: true, competencyId: true, level: true },
      });
      out = competencyReport({
        classSize: live.length,
        competencies: mapped.map((m) => ({
          id: m.competency.id,
          name: m.competency.name,
          records: recs.filter((r) => r.competencyId === m.competency.id),
        })),
      });
      break;
    }
    case "interventions": {
      const items = await prisma.supportIntervention.findMany({
        where: { courseId },
        orderBy: { createdAt: "desc" },
        take: MAX_ROWS,
      });
      const students = await prisma.student.findMany({
        where: { userId: { in: items.map((i) => i.studentUserId) } },
        select: { userId: true, fullName: true, studentNumber: true },
      });
      const who = new Map(students.map((s) => [s.userId, s]));
      out = interventionReport({
        items: items.map((i) => ({
          fullName: who.get(i.studentUserId)?.fullName ?? "Former learner",
          studentNumber: who.get(i.studentUserId)?.studentNumber ?? "",
          reason: i.reason,
          action: i.action,
          status: i.status,
          outcome: i.outcome,
          createdAt: i.createdAt,
          closedAt: i.closedAt,
        })),
      });
      break;
    }
    case "trainer-activity": {
      const [lessons, assignments, graded, waiting, notes, live2] = await Promise.all([
        prisma.lesson.groupBy({
          by: ["isPublished"],
          where: { module: { courseId } },
          _count: { _all: true },
        }),
        prisma.assignment.count({ where: { courseId, status: "PUBLISHED" } }),
        prisma.submission.findMany({
          where: { assignment: { courseId }, isDraft: false, gradedAt: { not: null } },
          select: { submittedAt: true, gradedAt: true },
          take: MAX_ROWS,
        }),
        prisma.submission.count({
          where: { assignment: { courseId }, isDraft: false, gradedAt: null },
        }),
        prisma.courseAnnouncement.count({ where: { courseId, status: "SENT" } }),
        prisma.liveClassSession.count({ where: { courseId, status: "ENDED" } }),
      ]);
      out = trainerActivity({
        lessonsPublished: lessons.find((l) => l.isPublished)?._count._all ?? 0,
        lessonsDraft: lessons.find((l) => !l.isPublished)?._count._all ?? 0,
        assignmentsPublished: assignments,
        marked: graded.map((g) => ({ submittedAt: g.submittedAt, gradedAt: g.gradedAt! })),
        awaitingMarking: waiting,
        announcements: notes,
        liveClasses: live2,
      });
      break;
    }
    default:
      return { ok: false, status: 404, message: "Unknown report." };
  }

  let anonymised = false;
  if (opts.anonymise) {
    const a = anonymise(out, def, live.length);
    if (!a.ok) return { ok: false, status: 422, message: a.message };
    out = a.out;
    anonymised = def.personal;
  }
  const truncated = out.rows.length > MAX_ROWS;
  if (truncated) out = { ...out, rows: out.rows.slice(0, MAX_ROWS) };
  return {
    ok: true,
    key,
    label: def.label,
    courseTitle: roster.title,
    anonymised,
    truncated,
    generatedAt: now.toISOString(),
    classSize: live.length,
    out,
    fileName: csvFileName(`${roster.title} ${def.label}${anonymised ? " anonymised" : ""}`),
  };
}

export const reportCsv = (r: Extract<RunResult, { ok: true }>): string =>
  objectsToCsv(r.out.rows, r.out.columns);
