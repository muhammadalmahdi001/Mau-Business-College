// A37 DATA010 — attendance import: one AttendanceRecord per student, class session day. The student must be enrolled (not withdrawn) on the unit; the record is
// attached to the course (class) the enrolment points at, falling back to the unit's only course. A second record for the same student, course and day is refused.
import { prisma } from "./prisma.js";
import {
  type Actor,
  type CommitResult,
  type Importer,
  type Line,
  type Row,
  bad,
  chunk,
  emptyResult,
  lc,
  studentsByNumber,
  toDate,
  unitsByCode,
} from "./import-kit-37.js";
async function courseFor(studentId: string, unitId: string): Promise<string | null> {
  const en = await prisma.enrollment.findFirst({
    where: { studentId, unitId, status: { not: "withdrawn" } },
    select: { courseId: true },
  });
  if (!en) return null;
  if (en.courseId) return en.courseId;
  const cs = await prisma.course.findMany({ where: { unitId }, select: { id: true }, take: 2 });
  return cs.length === 1 ? cs[0].id : null;
}
export async function existing(rows: Row[]) {
  const out = new Map<number, string>();
  const sts = await studentsByNumber(rows.map((r) => r.studentNumber)),
    units = await unitsByCode(rows.map((r) => r.unitCode));
  const keys = new Set<string>();
  for (const part of chunk(
    [...sts.values()].map((s) => s.id),
    300,
  ))
    for (const a of await prisma.attendanceRecord.findMany({
      where: { studentId: { in: part } },
      select: { studentId: true, courseId: true, sessionDate: true },
      take: 100_000,
    }))
      keys.add(`${a.studentId}|${a.courseId}|${a.sessionDate.toISOString().slice(0, 10)}`);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i],
      s = sts.get(lc(r.studentNumber)),
      u = units.get(lc(r.unitCode));
    if (!s || !u) continue;
    const cid = await courseFor(s.id, u.id);
    if (cid && keys.has(`${s.id}|${cid}|${r.sessionDate.slice(0, 10)}`))
      out.set(i + 2, "Attendance for this student and day is already recorded");
  }
  return out;
}
export async function commit(actor: Actor, rows: Line[]): Promise<CommitResult> {
  const res = emptyResult();
  const sts = await studentsByNumber(rows.map((x) => x.r.studentNumber)),
    units = await unitsByCode(rows.map((x) => x.r.unitCode));
  for (const { line, r } of rows) {
    try {
      const s = sts.get(lc(r.studentNumber));
      if (!s) throw new Error(`Student ${r.studentNumber} not found`);
      const u = units.get(lc(r.unitCode));
      if (!u) throw new Error(`Unit ${r.unitCode} not found`);
      const courseId = await courseFor(s.id, u.id);
      if (!courseId)
        throw new Error(
          "The student is not enrolled on this unit, or the unit has several classes and the enrolment names none",
        );
      const status = r.status.toUpperCase();
      const rec = await prisma.attendanceRecord.create({
        data: {
          studentId: s.id,
          courseId,
          sessionDate: toDate(r.sessionDate),
          present: status === "PRESENT" || status === "LATE",
          status,
          note: r.note || null,
          recordedById: actor.id,
        },
      });
      res.createdIds.push({ type: "attendanceRecord", id: rec.id });
      res.successRows++;
    } catch (e) {
      bad(res, line, e);
    }
  }
  return res;
}
export const attendanceImporter: Importer = { existing, commit };
