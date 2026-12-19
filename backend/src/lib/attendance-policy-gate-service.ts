// A32 ATT023 — attendance policy integration: exams (and certificates) can require a minimum attendance percentage; excused sessions are not held against the student.
import { prisma } from "./prisma.js";
import { attendanceGate } from "./attendance-ops-rules.js";
import { getAttendancePolicy } from "./attendance-policy-service.js";

async function rowsFor(userId: string, courseId: string) {
  const st = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!st) return null;
  return prisma.attendanceRecord.findMany({
    where: { studentId: st.id, courseId },
    select: { status: true, present: true },
    take: 2000,
  });
}
/** A message when attendance keeps this student out of the assessment, else null. Off unless the policy sets a minimum. */
export async function examAttendanceBlock(
  userId: string,
  assessmentId: string,
): Promise<string | null> {
  const policy = await getAttendancePolicy();
  if (policy.examMinPercent <= 0) return null;
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true },
  });
  if (!a) return null;
  const rows = await rowsFor(userId, a.courseId);
  return rows ? attendanceGate(rows, policy.examMinPercent).message : null;
}
export async function certificateAttendanceBlock(
  userId: string,
  courseId: string,
): Promise<string | null> {
  const policy = await getAttendancePolicy();
  if (policy.certificateMinPercent <= 0) return null;
  const rows = await rowsFor(userId, courseId);
  return rows ? attendanceGate(rows, policy.certificateMinPercent).message : null;
}
