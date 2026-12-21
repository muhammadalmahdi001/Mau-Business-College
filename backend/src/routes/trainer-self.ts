import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { courseRoster } from "../lib/enrolment-service-db.js";
import { rosterCsvRows, rosterFileName } from "../lib/enrolment-eligibility.js";
import { toCsv } from "../lib/quiz-engine.js";
import { cleanJoinLink, slotProblem } from "../lib/trainer-student-comms.js";
import { sendDirectMessage, trainersForStudent } from "../lib/trainer-student-comms-db.js";
import { currentThresholds } from "../lib/at-risk-service.js"; // A25
import {
  atRiskFlags,
  cohortStats,
  engagementStats,
  studentOnRoster,
} from "../lib/trainer-insights.js";
import { distinctCount, teachingLoad, ungradedCount } from "../lib/trainer-workload.js";
import { canTeachCourse, canViewCourseAsStaff } from "../lib/course-access.js";
import { attendanceRate as rateOfAttendance } from "../lib/attendance-rules.js";
import { postCourseAnnouncement } from "../lib/course-announcement-service.js";
import { namesForUsers } from "../lib/user-names.js";
import { inboxRows } from "../lib/trainer-student-comms.js";

export const trainerSelfRouter = Router();

// Course-scoped data (rosters, at-risk lists, analytics) is for that course's
// own trainer or oversight staff — previously any logged-in user, students
// included, could read any course's roster by guessing its id.
async function staffGuard(
  req: AuthedRequest,
  res: { status: (n: number) => { json: (b: unknown) => unknown } },
  courseId: string,
): Promise<boolean> {
  if (await canViewCourseAsStaff(req.user!, courseId)) return true;
  res.status(403).json({ message: "You don't teach this course." });
  return false;
}

// A5 (CRS016/CRS003): a trainer's teaching load is the courses they lead or co-teach, never archived ones.
const TEACHING_ROLES = ["CO_TRAINER", "ASSISTANT"];
function taughtBy(trainerId: string) {
  return {
    archivedAt: null,
    OR: [{ trainerId }, { coTrainers: { some: { trainerId, role: { in: TEACHING_ROLES } } } }],
  };
}

trainerSelfRouter.get("/dashboard", requireAuth, async (req: AuthedRequest, res) => {
  const trainer = await prisma.trainer.findUnique({ where: { userId: req.user!.id } });
  if (!trainer) return res.status(404).json({ message: "No trainer record for this account." });
  const taught = await prisma.course.findMany({
    where: taughtBy(trainer.id),
    include: {
      assignments: {
        where: { status: "PUBLISHED" },
        include: { submissions: { where: { isDraft: false } } },
      },
      assessments: { where: { isDraft: false }, include: { submissions: true } },
    },
  });

  // A9 (TRN001): the roster is the single definition of "this course's live students" (course-level enrolments honoured,
  // withdrawn excluded), so head-counts and the ungraded figure agree with the roster page.
  const allLive = new Set<string>();
  const courses = [];
  for (const c of taught) {
    const roster = await courseRoster(c.id, false);
    const live = new Set((roster?.rows ?? []).map((r) => r.userId));
    live.forEach((u) => allLive.add(u));
    courses.push({
      courseId: c.id,
      title: c.title,
      studentCount: live.size,
      ungradedSubmissions: ungradedCount(
        [
          ...c.assignments.flatMap((a) => a.submissions),
          ...c.assessments.flatMap((a) => a.submissions),
        ],
        live,
      ),
    });
  }

  res.json({
    trainerName: trainer.fullName,
    licenceExpiry: trainer.licenceExpiry,
    courses,
    totalUngraded: teachingLoad(courses).totalUngraded,
    totalStudents: distinctCount(allLive),
  });
});

// A6b (ENR): this course's own live students only (withdrawn hidden unless ?includeWithdrawn=true), plus a CSV export.
trainerSelfRouter.get("/roster/:courseId", requireAuth, async (req: AuthedRequest, res) => {
  if (!(await staffGuard(req, res, req.params.courseId))) return;
  const roster = await courseRoster(req.params.courseId, req.query.includeWithdrawn === "true");
  if (!roster) return res.status(404).json({ message: "Course not found." });
  res.json(
    roster.rows.map((r) => ({
      studentId: r.studentId,
      userId: r.userId,
      fullName: r.fullName,
      studentNumber: r.studentNumber,
      status: r.status,
      semester: r.semester,
    })),
  );
});

trainerSelfRouter.get(
  "/roster/:courseId/export.csv",
  requireAuth,
  async (req: AuthedRequest, res) => {
    if (!(await staffGuard(req, res, req.params.courseId))) return;
    const roster = await courseRoster(req.params.courseId, req.query.includeWithdrawn === "true");
    if (!roster) return res.status(404).json({ message: "Course not found." });
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "ROSTER_EXPORTED",
        entityType: "Course",
        entityId: req.params.courseId,
        metadata: { rows: roster.rows.length },
      },
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${rosterFileName(roster.title)}"`);
    res.send(toCsv(rosterCsvRows(roster.rows)));
  },
);

// The trainer's courses in the lightest useful shape — what every course /
// assessment / assignment dropdown in the portal needs, so no page ever asks a
// trainer to type or paste a database id. SUPER_ADMIN sees every course.
trainerSelfRouter.get("/course-options", requireAuth, async (req: AuthedRequest, res) => {
  let where: Record<string, unknown>;
  if (req.user!.role === "SUPER_ADMIN") {
    where = { archivedAt: null };
  } else {
    const trainer = await prisma.trainer.findUnique({
      where: { userId: req.user!.id },
      select: { id: true },
    });
    if (!trainer) return res.status(404).json({ message: "No trainer record for this account." });
    where = taughtBy(trainer.id);
  }
  const courses = await prisma.course.findMany({
    where,
    orderBy: { title: "asc" },
    select: {
      id: true,
      title: true,
      lmsEngine: true,
      unit: { select: { id: true, title: true, code: true, programmeId: true } },
      assessments: {
        select: { id: true, title: true, type: true, totalMarks: true, isDraft: true },
        orderBy: { title: "asc" },
      },
      assignments: {
        select: { id: true, title: true, totalMarks: true },
        orderBy: { title: "asc" },
      },
    },
  });
  res.json(courses);
});

// Real course + module + lesson content for "My Courses" on the trainer side.
trainerSelfRouter.get("/courses", requireAuth, async (req: AuthedRequest, res) => {
  const trainer = await prisma.trainer.findUnique({
    where: { userId: req.user!.id },
    select: { id: true },
  });
  if (!trainer) return res.status(404).json({ message: "No trainer record for this account." });
  const courses = await prisma.course.findMany({
    where: taughtBy(trainer.id),
    include: {
      modules: { include: { lessons: true }, orderBy: { order: "asc" } },
      // TP034/035/036 — the AI assistant needs to ground a draft in a
      // real unit and know which unit/module to save into; this was
      // previously left out since nothing here needed it before.
      unit: { select: { id: true, title: true, code: true } },
    },
  });
  res.json(courses);
});

// Real, transparent at-risk signals — computed from actual data, not
// invented. Three independent checks, each individually labeled so a
// trainer can see exactly why a student was flagged:
//   1. No login in 12+ days (User.lastLoginAt)
//   2. An assignment deadline has passed with no submission
//   3. Score dropped between a student's two most recent graded
//      submissions in this course
trainerSelfRouter.get("/at-risk/:courseId", requireAuth, async (req: AuthedRequest, res) => {
  if (!(await staffGuard(req, res, req.params.courseId))) return;
  const course = await prisma.course.findUnique({
    where: { id: req.params.courseId },
    include: {
      assignments: { include: { submissions: { where: { isDraft: false } } } },
      assessments: { where: { isDraft: false }, include: { submissions: true } },
    },
  });
  if (!course) return res.status(404).json({ message: "Course not found." });
  // A9 (TRN029): this course's live roster only, and percent-based comparisons (lib/trainer-insights.ts).
  const roster = await courseRoster(course.id, false);
  const users = await prisma.user.findMany({
    where: { id: { in: (roster?.rows ?? []).map((r) => r.userId) } },
    select: { id: true, lastLoginAt: true },
  });
  const login = new Map(users.map((u) => [u.id, u.lastLoginAt]));
  res.json(
    atRiskFlags(
      (roster?.rows ?? []).map((r) => ({
        studentId: r.studentId,
        userId: r.userId,
        fullName: r.fullName,
        lastLoginAt: login.get(r.userId) ?? null,
      })),
      course.assignments.map((a) => ({
        title: a.title,
        dueAt: a.dueAt,
        status: a.status,
        submittedBy: new Set(a.submissions.map((x) => x.studentUserId)),
      })),
      course.assessments.map((a) => ({
        totalMarks: a.totalMarks,
        scored: a.submissions
          .filter((x) => x.score !== null)
          .map((x) => ({ userId: x.studentUserId, score: x.score!, at: x.gradedAt })),
      })),
      new Date(),
      (await currentThresholds()).inactiveDays, // A25: same threshold as the staff at-risk list (trap 10)
    ),
  );
});

// TP022 — cohort analytics: aggregates real per-assessment analytics
// (identical mean/pass-rate math to GET /exams/assessments/:id/analytics)
// across every assessment in the course, so a trainer sees the whole
// cohort's performance in one place instead of assessment-by-assessment.
trainerSelfRouter.get(
  "/cohort-analytics/:courseId",
  requireAuth,
  async (req: AuthedRequest, res) => {
    if (!(await staffGuard(req, res, req.params.courseId))) return;
    const course = await prisma.course.findUnique({
      where: { id: req.params.courseId },
      include: { assessments: { where: { isDraft: false }, include: { submissions: true } } },
    });
    if (!course) return res.status(404).json({ message: "Course not found." });
    const roster = await courseRoster(course.id, false);
    const live = new Set((roster?.rows ?? []).map((r) => r.userId));
    // A9 (TRN031): live students only, institution pass mark, same head-count as the roster page.
    const stats = cohortStats(
      course.assessments.map((a) => ({
        assessmentId: a.id,
        title: a.title,
        totalMarks: a.totalMarks,
        scores: a.submissions
          .filter((s) => s.score !== null && live.has(s.studentUserId))
          .map((s) => s.score!),
      })),
    );
    res.json({ courseTitle: course.title, enrolledCount: live.size, ...stats });
  },
);

// TP021 — individual student performance within one course: every graded
// submission (assessment + assignment), attendance rate, and current
// enrollment status, all computed from real rows.
trainerSelfRouter.get(
  "/student-performance/:courseId/:studentId",
  requireAuth,
  async (req: AuthedRequest, res) => {
    if (!(await staffGuard(req, res, req.params.courseId))) return;
    // A9 (TRN028): only a student on this course's roster can be opened (previously any student id worked).
    const roster = await courseRoster(req.params.courseId, true);
    if (
      !roster ||
      !studentOnRoster(
        roster.rows.map((r) => r.studentId),
        req.params.studentId,
      )
    )
      return res.status(404).json({ message: "Student not found on this course." });
    const student = await prisma.student.findUnique({ where: { id: req.params.studentId } });
    if (!student) return res.status(404).json({ message: "Student not found." });

    const course = await prisma.course.findUnique({
      where: { id: req.params.courseId },
      include: {
        assessments: { include: { submissions: true } },
        assignments: { include: { submissions: { where: { isDraft: false } } } },
      },
    });
    if (!course) return res.status(404).json({ message: "Course not found." });

    const assessmentResults = course.assessments
      .map((a) => {
        const submission = a.submissions.find((s) => s.studentUserId === student.userId);
        return {
          title: a.title,
          totalMarks: a.totalMarks,
          score: submission?.score ?? null,
          submittedAt: submission?.submittedAt ?? null,
        };
      })
      .filter((r) => r.submittedAt !== null);

    const assignmentResults = course.assignments.map((a) => {
      const submission = a.submissions.find((s) => s.studentUserId === student.userId);
      return {
        title: a.title,
        dueAt: a.dueAt,
        submitted: !!submission,
        score: submission?.score ?? null,
      };
    });

    const attendanceRecords = await prisma.attendanceRecord.findMany({
      where: { studentId: student.id, courseId: course.id },
      select: { present: true, status: true },
    });
    // A14 (ATT011): the same percentage the attendance page, alerts and exports use (whole number; null until a session counts).
    const attendanceDetail = rateOfAttendance(attendanceRecords);
    const attendanceRate = attendanceDetail.rate;

    const enrollment = roster.rows.find((r) => r.studentId === student.id) ?? null;

    res.json({
      studentName: student.fullName,
      studentNumber: student.studentNumber,
      enrollmentStatus: enrollment?.status ?? null,
      assessmentResults,
      assignmentResults,
      attendanceRate,
      attendanceDetail,
    });
  },
);

// TP040 — trainer performance profile: combines teaching workload, CPD,
// and student feedback into one real, computed view.
trainerSelfRouter.get("/performance-profile", requireAuth, async (req: AuthedRequest, res) => {
  const trainer = await prisma.trainer.findUnique({
    where: { userId: req.user!.id },
    include: {
      courses: true,
      cpdActivities: true,
    },
  });
  if (!trainer) return res.status(404).json({ message: "No trainer record for this account." });

  const courseIds = trainer.courses.map((c) => c.id);
  const feedback = await prisma.courseFeedback.findMany({
    where: { courseId: { in: courseIds }, type: "trainer" },
  });
  const averageRating =
    feedback.length > 0 ? feedback.reduce((s, f) => s + f.rating, 0) / feedback.length : null;
  const totalCpdHours = trainer.cpdActivities.reduce((s, a) => s + a.hours, 0);

  res.json({
    trainerName: trainer.fullName,
    coursesTaught: trainer.courses.length,
    licenceExpiry: trainer.licenceExpiry,
    totalCpdHours,
    studentFeedbackCount: feedback.length,
    averageStudentRating: averageRating,
  });
});

// ---------------------------------------------------------------------------
// TP029 — trainer announcements: course-scoped, distinct from the
// institution-wide broadcast (AD013). Reuses the shared Notification
// model — a real row for every real student actually enrolled in the
// course's unit, not an institution-wide blast for a course-specific
// message.
// ---------------------------------------------------------------------------
const announcementSchema = z.object({
  courseId: z.string(),
  title: z.string().min(2),
  body: z.string().min(2),
});

trainerSelfRouter.post("/announcements", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = announcementSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Provide courseId, title, and body." });
  if (!(await canTeachCourse(req.user!, parsed.data.courseId)))
    return res.status(403).json({ message: "You don't teach this course." });
  const trainer = await prisma.trainer.findUnique({
    where: { userId: req.user!.id },
    select: { id: true },
  });
  if (!trainer) return res.status(403).json({ message: "Only trainers can post announcements." });
  // A14 (COM005/COM006): a real announcement (it appears in students' feeds) sent to this course's own class list,
  // honouring each person's notification preferences — not every enrolment of the unit.
  const r = await postCourseAnnouncement({
    courseId: parsed.data.courseId,
    trainerId: trainer.id,
    actorId: req.user!.id,
    title: parsed.data.title,
    content: parsed.data.body,
  });
  if (!r.ok) return res.status(r.status).json({ message: r.message });
  res
    .status(201)
    .json({
      recipientCount: r.recipients,
      delivered: r.created,
      alreadyNotified: r.skipped,
      muted: r.muted,
      announcementId: r.announcement.id,
    });
});

// ---------------------------------------------------------------------------
// TP030 — student messaging: real, private one-to-one messages. Only the
// two participants in a thread can read it — never institution-wide, never
// visible to other students.
// ---------------------------------------------------------------------------
const messageSchema = z.object({ recipientId: z.string().min(1), body: z.string() });

trainerSelfRouter.post("/messages", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = messageSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Provide recipientId and body." });
  // A9 (TRN039): only trainer<->student pairs that share a course (lib/trainer-student-comms.ts).
  const r = await sendDirectMessage(
    { id: req.user!.id, role: req.user!.role },
    parsed.data.recipientId,
    parsed.data.body,
  );
  if (!r.ok) return res.status(r.status).json({ message: r.message });
  res.status(201).json(r.value);
});

// A9 (STU027/TRN039): the trainers a student can write to, so no one has to look up or paste a user id.
trainerSelfRouter.get("/my-trainers", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  res.json(await trainersForStudent(student.id));
});

trainerSelfRouter.get(
  "/messages/thread/:otherUserId",
  requireAuth,
  async (req: AuthedRequest, res) => {
    const messages = await prisma.directMessage.findMany({
      where: {
        OR: [
          { senderId: req.user!.id, recipientId: req.params.otherUserId },
          { senderId: req.params.otherUserId, recipientId: req.user!.id },
        ],
      },
      orderBy: { sentAt: "asc" },
    });
    // Mark messages sent TO the current user as read now that they've opened the thread.
    await prisma.directMessage.updateMany({
      where: { senderId: req.params.otherUserId, recipientId: req.user!.id, readAt: null },
      data: { readAt: new Date() },
    });
    res.json(messages);
  },
);

trainerSelfRouter.get("/messages/inbox", requireAuth, async (req: AuthedRequest, res) => {
  const me = req.user!.id;
  const [messages, unread] = await Promise.all([
    prisma.directMessage.findMany({
      where: { OR: [{ senderId: me }, { recipientId: me }] },
      orderBy: { sentAt: "desc" },
      take: 500,
    }),
    prisma.directMessage.groupBy({
      by: ["senderId"],
      where: { recipientId: me, readAt: null },
      _count: { _all: true },
    }),
  ]);
  // One row per conversation partner (latest message), newest conversation first, with how many of their messages are unread.
  const rows = inboxRows(messages, me, new Map(unread.map((u) => [u.senderId, u._count._all])));
  // A14: names come from the student / trainer / staff profile — User has no fullName column, so the old select threw.
  const names = await namesForUsers(rows.map((r) => r.partnerId));
  res.json(rows.map((r) => ({ ...r, partnerName: names.get(r.partnerId)?.name ?? null })));
});

// ---------------------------------------------------------------------------
// TP028 — virtual office hours: real published availability.
// ---------------------------------------------------------------------------
const officeHourSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  link: z.string().max(2000).optional().nullable(),
});

trainerSelfRouter.post("/office-hours", requireAuth, async (req: AuthedRequest, res) => {
  if (req.user!.role !== "TRAINER" && req.user!.role !== "SUPER_ADMIN")
    return res.status(403).json({ message: "Only trainers can publish office hours." });
  const parsed = officeHourSchema.safeParse(req.body);
  if (!parsed.success)
    return res.status(400).json({ message: "Provide dayOfWeek, startTime, and endTime." });
  // A9 (TRN037): validated times, no overlaps, plain web link only (lib/trainer-student-comms.ts).
  const link = cleanJoinLink(parsed.data.link);
  if (link === null)
    return res
      .status(400)
      .json({ message: "Use a join link that starts with http:// or https://." });
  const existing = await prisma.officeHourSlot.findMany({
    where: { trainerId: req.user!.id, active: true },
    select: { id: true, dayOfWeek: true, startTime: true, endTime: true },
  });
  const problem = slotProblem(parsed.data, existing);
  if (problem) return res.status(400).json({ message: problem });
  const slot = await prisma.officeHourSlot.create({
    data: {
      trainerId: req.user!.id,
      dayOfWeek: parsed.data.dayOfWeek,
      startTime: parsed.data.startTime,
      endTime: parsed.data.endTime,
      link: link ?? null,
    },
  });
  res.status(201).json(slot);
});

trainerSelfRouter.get("/office-hours/mine", requireAuth, async (req: AuthedRequest, res) => {
  const slots = await prisma.officeHourSlot.findMany({
    where: { trainerId: req.user!.id },
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
  });
  res.json(slots);
});

trainerSelfRouter.get("/office-hours/:trainerId", requireAuth, async (req: AuthedRequest, res) => {
  const slots = await prisma.officeHourSlot.findMany({
    where: { trainerId: req.params.trainerId, active: true },
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
  });
  res.json(slots);
});

trainerSelfRouter.delete("/office-hours/:id", requireAuth, async (req: AuthedRequest, res) => {
  const removed = await prisma.officeHourSlot.deleteMany({
    where: { id: req.params.id, trainerId: req.user!.id },
  });
  if (removed.count === 0) return res.status(404).json({ message: "Office-hour slot not found." });
  res.status(204).send();
});

// ---------------------------------------------------------------------------
// TP033 — course analytics: completion and engagement, distinct from the
// per-assessment mean/pass-rate already covered by cohort-analytics
// (TP022, batch 23). Real completion rate (enrollment status) and real
// engagement (last login recency, assignment submission rate) — no
// invented "engagement score."
// ---------------------------------------------------------------------------
trainerSelfRouter.get(
  "/course-engagement/:courseId",
  requireAuth,
  async (req: AuthedRequest, res) => {
    if (!(await staffGuard(req, res, req.params.courseId))) return;
    const course = await prisma.course.findUnique({
      where: { id: req.params.courseId },
      include: {
        assignments: {
          where: { status: "PUBLISHED" },
          include: { submissions: { where: { isDraft: false } } },
        },
      },
    });
    if (!course) return res.status(404).json({ message: "Course not found." });
    // A9 (TRN031): rates are over this course's live roster, published work and handed-in submissions only.
    const roster = await courseRoster(course.id, false);
    const rows = roster?.rows ?? [];
    const users = await prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.userId) } },
      select: { id: true, lastLoginAt: true },
    });
    res.json({
      courseTitle: course.title,
      ...engagementStats({
        liveUserIds: rows.map((r) => r.userId),
        completedUserIds: new Set(
          rows.filter((r) => r.status === "completed").map((r) => r.userId),
        ),
        lastLogin: new Map(users.map((u) => [u.id, u.lastLoginAt])),
        publishedAssignments: course.assignments.map((a) => ({
          submittedBy: new Set(a.submissions.map((x) => x.studentUserId)),
        })),
        now: new Date(),
      }),
    });
  },
);
