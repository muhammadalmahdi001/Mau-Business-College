// A33 EXM005 — keeps an assessment's candidate registrations in step with course enrolment: adds new enrolments, withdraws people who left, restores people who came back.
import { prisma } from "./prisma.js";
import { registrationDiff } from "./a33-exam-rules.js";
import { audit, enrolledStudentIds, fail } from "./a33-kit.js";

export async function syncRegistrations(assessmentId: string, actorId: string | null) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const [enrolled, rows] = await Promise.all([
    enrolledStudentIds(a.courseId),
    prisma.examRegistration.findMany({
      where: { assessmentId },
      select: { studentId: true, status: true },
    }),
  ]);
  const d = registrationDiff(enrolled, rows);
  const now = new Date();
  if (d.toAdd.length)
    await prisma.examRegistration.createMany({
      data: d.toAdd.map((studentId) => ({ assessmentId, studentId })),
      skipDuplicates: true,
    });
  if (d.toRestore.length)
    await prisma.examRegistration.updateMany({
      where: { assessmentId, studentId: { in: d.toRestore } },
      data: { status: "registered", reason: null, syncedAt: now },
    });
  if (d.toWithdraw.length)
    await prisma.examRegistration.updateMany({
      where: { assessmentId, studentId: { in: d.toWithdraw } },
      data: { status: "withdrawn", reason: "No longer enrolled in the course", syncedAt: now },
    });
  if (actorId && (d.toAdd.length || d.toRestore.length || d.toWithdraw.length))
    await audit(actorId, "EXAM_REGISTRATIONS_SYNCED", "Assessment", assessmentId, {
      added: d.toAdd.length,
      restored: d.toRestore.length,
      withdrawn: d.toWithdraw.length,
    });
  return {
    added: d.toAdd.length,
    restored: d.toRestore.length,
    withdrawn: d.toWithdraw.length,
    registered: enrolled.length,
  };
}
export async function registrationRoster(assessmentId: string) {
  const rows = await prisma.examRegistration
    .findMany({ where: { assessmentId }, orderBy: { createdAt: "asc" } as never, take: 2000 })
    .catch(() => prisma.examRegistration.findMany({ where: { assessmentId }, take: 2000 }));
  const students = await prisma.student.findMany({
    where: { id: { in: rows.map((r) => r.studentId) } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const by = new Map(students.map((s) => [s.id, s]));
  return rows.map((r) => ({
    ...r,
    fullName: by.get(r.studentId)?.fullName ?? "Unknown",
    studentNumber: by.get(r.studentId)?.studentNumber ?? "",
  }));
}
/** Called when enrolment changes (withdrawal sync) so open exam registrations follow straight away. */
export async function syncForCourse(courseId: string) {
  const upcoming = await prisma.assessment.findMany({
    where: { courseId, OR: [{ scheduledAt: { gt: new Date() } }, { scheduledAt: null }] },
    select: { id: true },
    take: 50,
  });
  for (const a of upcoming) await syncRegistrations(a.id, null).catch(() => undefined);
  return upcoming.length;
}
