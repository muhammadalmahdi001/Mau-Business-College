// A14 (ATT001/002/006/007/011/014-017/025) — attendance service. Routes (manual marking, live-class sync, student view,
// reports, export) all go through here; the rules and the one attendance percentage live in attendance-rules.ts.
import { prisma } from "./prisma.js";
import { courseRoster } from "./enrolment-service-db.js";
import { excusedOn } from "./absence-excuse-service.js"; // A32 ATT008
import { logChanges } from "./attendance-change-log-service.js"; // A32 ATT010
import { toCsv } from "./quiz-engine.js";
import {
  analytics,
  attendanceCsvRows,
  attendanceFileName,
  checkAttendance,
  courseSummary,
  studentHistory,
  summaryCsvRows,
  unmarkable,
  statusOf,
  type AttendanceInput,
} from "./attendance-rules.js";

export class AttendanceRefused extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export type MarkInput = {
  courseId: string;
  sessionDate: Date;
  records: AttendanceInput;
  actorId: string;
  source: "manual" | "live-class" | "import" | "correction";
  liveSessionId?: string;
};

/**
 * Saves one session's attendance. Who may be marked is the course's own class list (the same list the roster page,
 * export and dashboard use) — before, any student of the same unit was accepted, including students on a sibling
 * section of the course. Re-marking a day corrects it and the correction is audit-logged.
 */
export async function markAttendance(input: MarkInput) {
  const checked = checkAttendance(input.records, input.sessionDate);
  if (!checked.ok) throw new AttendanceRefused(checked.message);
  const roster = await courseRoster(input.courseId, true);
  if (!roster) throw new AttendanceRefused("Course not found.", 404);
  const ids = checked.records.map((r) => r.studentId);
  if (
    unmarkable(
      ids,
      roster.rows.map((r) => ({ studentId: r.studentId, status: r.status })),
    ).length > 0
  ) {
    throw new AttendanceRefused("One or more students aren't on this course's class list.");
  }
  const day = checked.day;
  // A32 ATT008: an approved excuse covering this day turns an ABSENT mark into EXCUSED.
  const excused = await excusedOn(input.courseId, day, ids);
  for (const r of checked.records)
    if (r.status === "ABSENT" && excused.has(r.studentId)) {
      r.status = "EXCUSED";
      r.present = false;
      r.note = r.note ?? "Approved excuse";
    }
  const before = await prisma.attendanceRecord.findMany({
    where: { courseId: input.courseId, sessionDate: day, studentId: { in: ids } },
    select: { studentId: true, status: true, present: true },
  });
  const was = new Map(before.map((b) => [b.studentId, statusOf(b)]));
  await prisma.$transaction([
    ...checked.records.map((r) =>
      prisma.attendanceRecord.upsert({
        where: {
          studentId_courseId_sessionDate: {
            studentId: r.studentId,
            courseId: input.courseId,
            sessionDate: day,
          },
        },
        update: {
          present: r.present,
          status: r.status,
          note: r.note,
          minutesLate: r.minutesLate,
          recordedById: input.actorId,
        },
        create: {
          studentId: r.studentId,
          courseId: input.courseId,
          sessionDate: day,
          present: r.present,
          status: r.status,
          note: r.note,
          minutesLate: r.minutesLate,
          recordedById: input.actorId,
        },
      }),
    ),
    ...(input.liveSessionId
      ? [
          prisma.liveClassSession.update({
            where: { id: input.liveSessionId },
            data: { attendanceSyncedAt: new Date() },
          }),
        ]
      : []),
  ]);
  await logChanges(
    input.courseId,
    day,
    was as Map<string, string>,
    checked.records,
    input.actorId,
    input.source,
  ); // A32 ATT010
  const corrected = checked.records.filter(
    (r) => was.has(r.studentId) && was.get(r.studentId) !== r.status,
  ).length;
  await prisma.auditLog.create({
    data: {
      userId: input.actorId,
      action: "ATTENDANCE_MARKED",
      entityType: "Course",
      entityId: input.courseId,
      metadata: {
        date: day.toISOString().slice(0, 10),
        count: checked.records.length,
        corrected,
        source: input.source,
        ...(input.liveSessionId ? { liveSessionId: input.liveSessionId } : {}),
      },
    },
  });
  return { count: checked.records.length, sessionDate: day, corrected };
}

const REPORT_ROW_LIMIT = 20_000;

async function loadCourse(courseId: string) {
  const roster = await courseRoster(courseId, false);
  if (!roster) return null;
  const rows = await prisma.attendanceRecord.findMany({
    where: { courseId },
    include: { student: { select: { id: true, fullName: true, studentNumber: true } } },
    orderBy: { sessionDate: "desc" },
    take: REPORT_ROW_LIMIT,
  });
  const people = roster.rows.map((r) => ({
    studentId: r.studentId,
    fullName: r.fullName,
    studentNumber: r.studentNumber,
  }));
  return { title: roster.title, people, rows };
}

/** ATT014/015 — per-student figures for the class, lowest first, plus the course-wide figure. */
export async function courseAttendanceSummary(courseId: string) {
  const c = await loadCourse(courseId);
  if (!c) return null;
  return { courseId, title: c.title, ...courseSummary(c.people, c.rows) };
}

/** ATT025 — trend per session, risk bands and current absence runs. */
export async function courseAttendanceAnalytics(courseId: string) {
  const c = await loadCourse(courseId);
  if (!c) return null;
  return { courseId, title: c.title, ...analytics(c.people, c.rows) };
}

/** ATT017 — CSV of every record, or of the per-student summary. Formula-injection guarded by toCsv. */
export async function courseAttendanceCsv(courseId: string, kind: "records" | "summary") {
  const c = await loadCourse(courseId);
  if (!c) return null;
  const table =
    kind === "records"
      ? attendanceCsvRows(
          c.rows.map((r) => ({
            studentId: r.studentId,
            sessionDate: r.sessionDate,
            status: r.status,
            present: r.present,
            fullName: r.student.fullName,
            studentNumber: r.student.studentNumber,
            note: r.note,
            minutesLate: r.minutesLate,
          })),
        )
      : summaryCsvRows(courseSummary(c.people, c.rows).students);
  return { fileName: attendanceFileName(c.title, kind), csv: toCsv(table), rows: table.length - 1 };
}

/** ATT016 — a student's own sessions (optionally one course) with their figure per course and overall. */
export async function studentAttendanceHistory(studentId: string, courseId?: string) {
  const rows = await prisma.attendanceRecord.findMany({
    where: { studentId, ...(courseId ? { courseId } : {}) },
    include: { course: { select: { id: true, title: true } } },
    orderBy: { sessionDate: "desc" },
    take: 1000,
  });
  const shaped = rows.map((r) => ({
    id: r.id,
    courseId: r.courseId,
    courseTitle: r.course.title,
    sessionDate: r.sessionDate,
    status: statusOf(r),
    present: r.present,
    note: r.note,
    minutesLate: r.minutesLate,
  }));
  return { records: shaped, ...studentHistory(shaped) };
}
