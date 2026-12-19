// A35 DATA026 — attendance export: one row per attendance record for a course, programme or date range, with student number (not name), status, minutes late and the session date.
import { prisma } from "./prisma.js";
import type { JobParams } from "./a35-dex-rules.js";

export const ATTENDANCE_COLS = [
  "sessionDate",
  "courseCode",
  "courseTitle",
  "studentNumber",
  "status",
  "minutesLate",
  "note",
];
export async function buildAttendanceExport(p: JobParams) {
  const rows = await prisma.attendanceRecord.findMany({
    where: {
      ...(p.courseId ? { courseId: p.courseId } : {}),
      ...(p.programmeId ? { course: { unit: { programmeId: p.programmeId } } } : {}),
      ...(p.from || p.to
        ? {
            sessionDate: {
              ...(p.from ? { gte: new Date(p.from) } : {}),
              ...(p.to ? { lte: new Date(p.to) } : {}),
            },
          }
        : {}),
    },
    select: {
      sessionDate: true,
      status: true,
      minutesLate: true,
      note: true,
      student: { select: { studentNumber: true } },
      course: { select: { title: true, unit: { select: { code: true } } } },
    },
    orderBy: [{ sessionDate: "asc" }, { id: "asc" }],
    take: 20001,
  });
  return {
    cols: ATTENDANCE_COLS,
    rows: rows.map((r) => ({
      sessionDate: r.sessionDate,
      courseCode: r.course.unit?.code,
      courseTitle: r.course.title,
      studentNumber: r.student.studentNumber,
      status: r.status,
      minutesLate: r.minutesLate,
      note: r.note,
    })),
  };
}
