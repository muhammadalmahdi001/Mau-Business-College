import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { canTeachCourse, canViewCourseAsStaff } from "../lib/course-access.js";
import { loadStudentCourseScope } from "../lib/student-course-scope-db.js"; // A10
import { timetableForCourses } from "../lib/student-assessment-scope.js";
import { statusOf } from "../lib/attendance-rules.js";
import { parseHm, timetableProblem } from "../lib/calendar-agenda.js";
import { loadStudentAgenda } from "../lib/calendar-agenda-db.js";
import { logView } from "../lib/attendance-view-log-service.js"; // A32 ATT020
import {
  AttendanceRefused,
  markAttendance,
  studentAttendanceHistory,
  courseAttendanceSummary,
  courseAttendanceAnalytics,
  courseAttendanceCsv,
} from "../lib/attendance-service.js";

export const attendanceRouter = Router();

// A14 (ATT002/006/007): each student carries a status (present | late | absent | excused), an optional note and, for
// late, the minutes late. The old `present` boolean is still accepted, so older clients keep working.
const markSchema = z.object({
  courseId: z.string(),
  sessionDate: z.string().datetime(),
  records: z.array(
    z.object({
      studentId: z.string(),
      present: z.boolean().optional(),
      status: z.string().optional(),
      note: z.string().max(1000).nullable().optional(),
      minutesLate: z.number().nullable().optional(),
    }),
  ),
});

function refused(res: { status: (n: number) => { json: (b: unknown) => unknown } }, e: unknown) {
  if (e instanceof AttendanceRefused) return res.status(e.status).json({ message: e.message });
  throw e;
}

// Trainer marks a whole class in one call — upserts so re-marking the same
// session just corrects it rather than creating duplicates.
attendanceRouter.post(
  "/mark",
  requireAuth,
  requireRole("TRAINER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = markSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid attendance payload." });

    if (!(await canTeachCourse(req.user!, parsed.data.courseId))) {
      return res.status(403).json({ message: "You don't teach this course." });
    }
    try {
      const out = await markAttendance({
        courseId: parsed.data.courseId,
        sessionDate: new Date(parsed.data.sessionDate),
        records: parsed.data.records,
        actorId: req.user!.id,
        source: "manual",
      });
      res.status(201).json(out);
    } catch (e) {
      return refused(res, e);
    }
  },
);

// ATT016 — the student's own history: every session (optionally one course), their figure per course and overall.
attendanceRouter.get("/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const courseId =
    typeof req.query.courseId === "string" && req.query.courseId ? req.query.courseId : undefined;
  const h = await studentAttendanceHistory(student.id, courseId);
  // Same array shape as before (id, sessionDate, present, course.title) plus status, note and minutesLate.
  res.json(
    h.records.map((r) => ({
      id: r.id,
      courseId: r.courseId,
      sessionDate: r.sessionDate,
      present: r.present,
      status: r.status,
      note: r.note,
      minutesLate: r.minutesLate,
      course: { title: r.courseTitle },
    })),
  );
});

attendanceRouter.get("/mine/summary", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({ where: { userId: req.user!.id } });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const h = await studentAttendanceHistory(student.id);
  res.json({ overall: h.overall, courses: h.courses });
});

// Staff-only from here: the course's own trainers, plus the oversight roles canViewCourseAsStaff already lists
// (department heads, registrar, QA…) — the old route was limited to TRAINER/SUPER_ADMIN so oversight staff got a 403.
async function staffOnly(
  req: AuthedRequest,
  res: { status: (n: number) => { json: (b: unknown) => unknown } },
) {
  if (await canViewCourseAsStaff(req.user!, req.params.courseId)) {
    await logView(
      req.user!,
      req.params.courseId,
      req.path.split("/").filter(Boolean).pop() ?? "course",
    );
    return true;
  } // A32 ATT020
  res.status(403).json({ message: "You don't teach this course." });
  return false;
}

attendanceRouter.get("/course/:courseId", requireAuth, async (req: AuthedRequest, res) => {
  if (!(await staffOnly(req, res))) return;
  const records = await prisma.attendanceRecord.findMany({
    where: { courseId: req.params.courseId },
    // A11: name and number only (the whole student record, ID details included, was returned before).
    include: { student: { select: { id: true, fullName: true, studentNumber: true } } },
    orderBy: { sessionDate: "desc" },
    take: 2000,
  });
  res.json(records.map((r) => ({ ...r, status: statusOf(r) })));
});

// ATT014/015 — per-student figures for the class (lowest first) and the course-wide figure.
attendanceRouter.get("/course/:courseId/summary", requireAuth, async (req: AuthedRequest, res) => {
  if (!(await staffOnly(req, res))) return;
  const out = await courseAttendanceSummary(req.params.courseId);
  if (!out) return res.status(404).json({ message: "Course not found." });
  res.json(out);
});

// ATT025 — trend per session, risk bands, current absence runs.
attendanceRouter.get(
  "/course/:courseId/analytics",
  requireAuth,
  async (req: AuthedRequest, res) => {
    if (!(await staffOnly(req, res))) return;
    const out = await courseAttendanceAnalytics(req.params.courseId);
    if (!out) return res.status(404).json({ message: "Course not found." });
    res.json(out);
  },
);

// ATT017 — CSV export (?kind=records | summary).
attendanceRouter.get(
  "/course/:courseId/export.csv",
  requireAuth,
  async (req: AuthedRequest, res) => {
    if (!(await staffOnly(req, res))) return;
    const kind = req.query.kind === "summary" ? "summary" : "records";
    const out = await courseAttendanceCsv(req.params.courseId, kind);
    if (!out) return res.status(404).json({ message: "Course not found." });
    await prisma.auditLog.create({
      data: {
        userId: req.user!.id,
        action: "ATTENDANCE_EXPORTED",
        entityType: "Course",
        entityId: req.params.courseId,
        metadata: { kind, rows: out.rows },
      },
    });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${out.fileName}"`);
    res.send(out.csv);
  },
);

export const timetableRouter = Router();

timetableRouter.get("/mine", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });

  // A10 — only courses the student can open: a withdrawn enrolment or a draft/archived/template course has no sessions here.
  const scope = await loadStudentCourseScope(student.id);
  const entries = await prisma.timetableEntry.findMany({
    where: { courseId: { in: scope.map((c) => c.courseId) } },
    include: { course: true },
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
  });
  res.json(
    timetableForCourses(
      entries,
      scope.map((c) => c.courseId),
    ),
  );
});

// A14 (CAL002/CAL003/CAL005): everything coming up for the student in one list — class sessions, live classes, assignment
// deadlines (their own extension applied), examinations and institution dates — grouped by day on the client.
timetableRouter.get("/agenda", requireAuth, async (req: AuthedRequest, res) => {
  const student = await prisma.student.findUnique({
    where: { userId: req.user!.id },
    select: { id: true, userId: true },
  });
  if (!student) return res.status(404).json({ message: "No student record for this account." });
  const days = Math.min(120, Math.max(1, Number(req.query.days) || 30));
  res.json({ days, items: await loadStudentAgenda(student, days) });
});

const entrySchema = z.object({
  courseId: z.string(),
  dayOfWeek: z.number().int().min(0).max(6),
  startTime: z.string(),
  endTime: z.string(),
  mode: z.enum(["live", "recorded_release"]).default("live"),
});

timetableRouter.post(
  "/",
  requireAuth,
  requireRole("REGISTRAR", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = entrySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid timetable entry." });
    // A14: "25:99", an end before the start and clashes with the course's own other sessions used to be accepted.
    const problem = timetableProblem(parsed.data);
    if (problem) return res.status(400).json({ message: problem });
    const sameDay = await prisma.timetableEntry.findMany({
      where: { courseId: parsed.data.courseId, dayOfWeek: parsed.data.dayOfWeek },
    });
    const a = parseHm(parsed.data.startTime)!,
      b = parseHm(parsed.data.endTime)!;
    const clash = sameDay.find((e) => {
      const s = parseHm(e.startTime),
        t = parseHm(e.endTime);
      return !!s && !!t && a.h * 60 + a.m < t.h * 60 + t.m && s.h * 60 + s.m < b.h * 60 + b.m;
    });
    if (clash)
      return res
        .status(409)
        .json({
          message: `That overlaps this course's ${clash.startTime}–${clash.endTime} session on the same day.`,
        });
    const entry = await prisma.timetableEntry.create({ data: parsed.data });
    res.status(201).json(entry);
  },
);
