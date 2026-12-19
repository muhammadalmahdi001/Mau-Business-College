// A33 EXM037 — record absence from an exam with a reason; detect no-shows after the sitting; excused absences feed deferral.
import { prisma } from "./prisma.js";
import { absenceProblem, absenceStatus, noShows } from "./a33-registry-rules.js";
import { audit, enrolledStudentIds, fail, notify, userIdOfStudent } from "./a33-kit.js";

export async function recordAbsence(
  input: { assessmentId: string; studentId: string; reasonCode: string; evidence?: string | null },
  actorId: string,
) {
  const bad = absenceProblem({ reasonCode: input.reasonCode, evidence: input.evidence ?? null });
  if (bad) fail(400, bad);
  const uid = await userIdOfStudent(input.studentId);
  if (!uid) return fail(404, "Student not found.");
  if (
    await prisma.submission.findFirst({
      where: { assessmentId: input.assessmentId, studentUserId: uid },
      select: { id: true },
    })
  )
    fail(409, "This candidate sat the exam; they cannot be recorded absent.");
  const data = {
    reasonCode: input.reasonCode,
    evidence: input.evidence?.trim() || null,
    status: absenceStatus(input.reasonCode, input.evidence ?? null),
    recordedById: actorId,
  };
  const row = await prisma.examAbsence.upsert({
    where: {
      assessmentId_studentId: { assessmentId: input.assessmentId, studentId: input.studentId },
    },
    create: { assessmentId: input.assessmentId, studentId: input.studentId, ...data },
    update: data,
  });
  await audit(actorId, "EXAM_ABSENCE_RECORDED", "ExamAbsence", row.id, { status: row.status });
  return row;
}
/** After the sitting: everyone enrolled with no script and no absence record is logged as an unexcused no-show and told. */
export async function recordNoShows(assessmentId: string, actorId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true, scheduledAt: true, durationMinutes: true, title: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  if (!a.scheduledAt || a.scheduledAt.getTime() + (a.durationMinutes ?? 120) * 60_000 > Date.now())
    fail(409, "The sitting has not finished yet.");
  const enrolled = await enrolledStudentIds(a.courseId);
  const students = await prisma.student.findMany({
    where: { id: { in: enrolled } },
    select: { id: true, userId: true },
  });
  const sat = (
    await prisma.submission.findMany({ where: { assessmentId }, select: { studentUserId: true } })
  ).map((s) => s.studentUserId);
  const satIds = students.filter((s) => sat.includes(s.userId)).map((s) => s.id);
  const known = (
    await prisma.examAbsence.findMany({ where: { assessmentId }, select: { studentId: true } })
  ).map((x) => x.studentId);
  const missing = noShows(enrolled, satIds, known);
  for (const id of missing) {
    await prisma.examAbsence.create({
      data: {
        assessmentId,
        studentId: id,
        reasonCode: "no_reason",
        status: "unexcused",
        recordedById: actorId,
      },
    });
    const uid = students.find((s) => s.id === id)?.userId;
    if (uid)
      await notify(
        uid,
        "Missed exam",
        `You did not sit ${a.title}. Contact the registry within 5 days if you had a valid reason.`,
      );
  }
  await audit(actorId, "EXAM_NO_SHOWS_RECORDED", "Assessment", assessmentId, {
    count: missing.length,
  });
  return { recorded: missing.length };
}
export async function excuseAbsence(id: string, evidence: string, actorId: string) {
  const r = await prisma.examAbsence.findUnique({ where: { id } });
  if (!r) return fail(404, "Absence not found.");
  if ((evidence ?? "").trim().length < 10) fail(400, "Describe the evidence seen.");
  await audit(actorId, "EXAM_ABSENCE_EXCUSED", "ExamAbsence", id);
  return prisma.examAbsence.update({
    where: { id },
    data: {
      status: "excused",
      evidence: evidence.trim(),
      reasonCode: r.reasonCode === "no_reason" ? "other" : r.reasonCode,
    },
  });
}
export const listAbsences = (assessmentId: string) =>
  prisma.examAbsence.findMany({
    where: { assessmentId },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
