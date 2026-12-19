// A32 ATT003 — authorised attendance import: only a trainer of the course or office staff; CSV is validated against the class list and applied through markAttendance (so excuses, history and audit all apply).
import { prisma } from "./prisma.js";
import {
  attendanceImportProblem,
  parseAttendanceCsv,
  validateAttendanceRows,
  type AttRow,
} from "./attendance-ops-rules.js";
import { markAttendance } from "./attendance-service.js";
import { courseRoster } from "./enrolment-service-db.js";
import { canTeachCourse } from "./course-access.js";
import { sessionDay } from "./attendance-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};
const OFFICE = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"];
async function authorise(actor: { id: string; role: string }, courseId: string) {
  if (!OFFICE.includes(actor.role) && !(await canTeachCourse(actor, courseId)))
    fail(403, "Only a trainer of this course or the registry can import attendance.");
}
export async function previewImport(
  courseId: string,
  sessionDate: Date,
  csv: string,
  actor: { id: string; role: string },
) {
  await authorise(actor, courseId);
  const parsed = parseAttendanceCsv(csv);
  if (parsed.problem) fail(400, parsed.problem);
  const roster = await courseRoster(courseId, true);
  if (!roster) return fail(404, "Course not found.");
  const { ok, errors } = validateAttendanceRows(
    parsed.rows,
    new Set(roster.rows.map((r) => r.studentNumber)),
    sessionDate,
  );
  const batch = await prisma.attendanceImportBatch.create({
    data: {
      courseId,
      sessionDate: sessionDay(sessionDate),
      uploadedById: actor.id,
      rowCount: parsed.rows.length,
      okCount: ok.length,
      errorCount: errors.length,
      rows: ok as unknown as object,
      errors: errors as unknown as object,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "ATTENDANCE_IMPORT_PREVIEWED",
      entityType: "AttendanceImportBatch",
      entityId: batch.id,
      metadata: { rows: parsed.rows.length, errors: errors.length },
    },
  });
  return {
    id: batch.id,
    rowCount: batch.rowCount,
    okCount: batch.okCount,
    errorCount: batch.errorCount,
    errors: errors.slice(0, 100),
  };
}
export async function commitImport(
  batchId: string,
  allowPartial: boolean,
  actor: { id: string; role: string },
) {
  const b = await prisma.attendanceImportBatch.findUnique({ where: { id: batchId } });
  if (!b) return fail(404, "Import not found.");
  await authorise(actor, b.courseId);
  const bad = attendanceImportProblem(b, allowPartial);
  if (bad) fail(409, bad);
  const rows = b.rows as unknown as AttRow[];
  const roster = await courseRoster(b.courseId, true);
  const idBy = new Map((roster?.rows ?? []).map((r) => [r.studentNumber, r.studentId]));
  const out = await markAttendance({
    courseId: b.courseId,
    sessionDate: b.sessionDate,
    actorId: actor.id,
    source: "import",
    records: rows
      .filter((r) => idBy.has(r.studentNumber))
      .map((r) => ({
        studentId: idBy.get(r.studentNumber)!,
        status: r.status,
        minutesLate: r.minutesLate,
        note: r.note,
      })),
  });
  await prisma.attendanceImportBatch.update({
    where: { id: batchId },
    data: { status: "committed", committedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "ATTENDANCE_IMPORT_APPLIED",
      entityType: "AttendanceImportBatch",
      entityId: batchId,
      metadata: { applied: out.count },
    },
  });
  return { applied: out.count, corrected: out.corrected, skippedWithErrors: b.errorCount };
}
