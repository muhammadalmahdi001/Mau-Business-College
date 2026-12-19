// A32 GRD034 — enrolled students with no submission: list them and record how each is treated (zero, excused, deferred, incomplete). The gradebook reads these.
import { prisma } from "./prisma.js";
import { missingProblem, missingStudents } from "./grade-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function listMissing(assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { course: { select: { unitId: true } } },
  });
  if (!a) return fail(404, "Assessment not found.");
  const enrol = await prisma.enrollment.findMany({
    where: { unitId: a.course.unitId, status: { not: "withdrawn" } },
    select: { student: { select: { userId: true, studentNumber: true, fullName: true } } },
    take: 5000,
  });
  const subs = await prisma.submission.findMany({
    where: { assessmentId, isDraft: false },
    select: { studentUserId: true },
    take: 5000,
  });
  const gone = new Set(
    missingStudents(
      enrol.map((e) => e.student.userId),
      subs.map((s) => s.studentUserId),
    ),
  );
  const treated = new Map(
    (await prisma.missingAssessmentRecord.findMany({ where: { assessmentId } })).map((r) => [
      r.studentUserId,
      r,
    ]),
  );
  return enrol
    .filter((e) => gone.has(e.student.userId))
    .map((e) => ({
      studentUserId: e.student.userId,
      studentNumber: e.student.studentNumber,
      fullName: e.student.fullName,
      treatment: treated.get(e.student.userId)?.treatment ?? null,
      reason: treated.get(e.student.userId)?.reason ?? null,
    }));
}
export async function recordTreatment(
  input: {
    assessmentId: string;
    studentUserId: string;
    treatment: string;
    reason: string;
    sourceConsiderationId?: string | null;
  },
  actorId: string,
) {
  const bad = missingProblem(input.treatment, input.reason);
  if (bad) fail(400, bad);
  if (
    await prisma.submission.findFirst({
      where: {
        assessmentId: input.assessmentId,
        studentUserId: input.studentUserId,
        isDraft: false,
      },
      select: { id: true },
    })
  )
    fail(409, "This student has a submission, so the assessment is not missing.");
  const row = await prisma.missingAssessmentRecord.upsert({
    where: {
      assessmentId_studentUserId: {
        assessmentId: input.assessmentId,
        studentUserId: input.studentUserId,
      },
    },
    create: {
      assessmentId: input.assessmentId,
      studentUserId: input.studentUserId,
      treatment: input.treatment,
      reason: input.reason.trim(),
      decidedById: actorId,
      sourceConsiderationId: input.sourceConsiderationId ?? null,
    },
    update: {
      treatment: input.treatment,
      reason: input.reason.trim(),
      decidedById: actorId,
      sourceConsiderationId: input.sourceConsiderationId ?? null,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "MISSING_ASSESSMENT_TREATED",
      entityType: "Assessment",
      entityId: input.assessmentId,
      metadata: { studentUserId: input.studentUserId, treatment: input.treatment },
    },
  });
  return row;
}
