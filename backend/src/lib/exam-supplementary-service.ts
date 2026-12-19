// A33 EXM036 — supplementary exams: request → decide → link the supplementary paper; the capped score is applied when results are read.
import { prisma } from "./prisma.js";
import { cappedScore, supplementaryProblem } from "./a33-registry-rules.js";
import { audit, fail, notify, userIdOfStudent } from "./a33-kit.js";

export async function requestSupplementary(
  input: {
    originalAssessmentId: string;
    studentId: string;
    reasonCode: string;
    markCapPercent?: number | null;
  },
  actorId: string,
) {
  const a = await prisma.assessment.findUnique({
    where: { id: input.originalAssessmentId },
    select: { totalMarks: true, passMarkPercent: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const uid = await userIdOfStudent(input.studentId);
  const sub = uid
    ? await prisma.submission.findFirst({
        where: {
          assessmentId: input.originalAssessmentId,
          studentUserId: uid,
          score: { not: null },
        },
        orderBy: { score: "desc" },
        select: { score: true },
      })
    : null;
  const open = await prisma.examSupplementary.findFirst({
    where: {
      originalAssessmentId: input.originalAssessmentId,
      studentId: input.studentId,
      status: { in: ["requested", "approved"] },
    },
    select: { id: true },
  });
  const bad = supplementaryProblem({
    reasonCode: input.reasonCode,
    markCapPercent: input.markCapPercent ?? null,
    origScorePercent: sub?.score != null && a.totalMarks ? (sub.score / a.totalMarks) * 100 : null,
    passMark: a.passMarkPercent ?? 50,
    alreadyRequested: !!open,
  });
  if (bad) fail(bad.includes("already") ? 409 : 400, bad);
  const row = await prisma.examSupplementary.create({
    data: {
      originalAssessmentId: input.originalAssessmentId,
      studentId: input.studentId,
      reasonCode: input.reasonCode,
      markCapPercent: input.markCapPercent ?? (input.reasonCode === "failed" ? 50 : null),
    },
  });
  await audit(actorId, "EXAM_SUPPLEMENTARY_REQUESTED", "ExamSupplementary", row.id);
  return row;
}
export async function decideSupplementary(
  id: string,
  approve: boolean,
  supplementaryAssessmentId: string | null,
  actorId: string,
) {
  const s = await prisma.examSupplementary.findUnique({ where: { id } });
  if (!s) return fail(404, "Request not found.");
  if (s.status !== "requested") fail(409, "Already decided.");
  if (approve) {
    if (!supplementaryAssessmentId) fail(400, "Choose the supplementary paper.");
    const p = await prisma.assessment.findUnique({
      where: { id: supplementaryAssessmentId! },
      select: { courseId: true },
    });
    const o = await prisma.assessment.findUnique({
      where: { id: s.originalAssessmentId },
      select: { courseId: true },
    });
    if (!p || !o || p.courseId !== o.courseId)
      fail(409, "The supplementary paper must be in the same course.");
  }
  const row = await prisma.examSupplementary.update({
    where: { id },
    data: {
      status: approve ? "approved" : "refused",
      decidedById: actorId,
      supplementaryAssessmentId: approve ? supplementaryAssessmentId : null,
    },
  });
  const uid = await userIdOfStudent(s.studentId);
  if (uid)
    await notify(
      uid,
      approve ? "Supplementary exam approved" : "Supplementary exam not approved",
      approve
        ? "Your supplementary sitting has been arranged. Check your timetable."
        : "Your request for a supplementary sitting was not approved.",
    );
  await audit(
    actorId,
    approve ? "EXAM_SUPPLEMENTARY_APPROVED" : "EXAM_SUPPLEMENTARY_REFUSED",
    "ExamSupplementary",
    id,
  );
  return row;
}
/** The score to record for a supplementary sitting after the cap. */
export async function supplementaryFinalPercent(id: string) {
  const s = await prisma.examSupplementary.findUnique({ where: { id } });
  if (!s || !s.supplementaryAssessmentId) return fail(404, "No supplementary paper is linked.");
  const [a, uid] = await Promise.all([
    prisma.assessment.findUnique({
      where: { id: s.supplementaryAssessmentId },
      select: { totalMarks: true },
    }),
    userIdOfStudent(s.studentId),
  ]);
  const sub = uid
    ? await prisma.submission.findFirst({
        where: {
          assessmentId: s.supplementaryAssessmentId,
          studentUserId: uid,
          score: { not: null },
        },
        orderBy: { score: "desc" },
        select: { score: true },
      })
    : null;
  if (!a || !a.totalMarks || sub?.score == null)
    return { raw: null, capped: null, capPercent: s.markCapPercent };
  const raw = (sub.score / a.totalMarks) * 100;
  return {
    raw: Math.round(raw * 10) / 10,
    capped: Math.round(cappedScore(raw, s.markCapPercent) * 10) / 10,
    capPercent: s.markCapPercent,
  };
}
export const listSupplementary = (f: { status?: string; assessmentId?: string }) =>
  prisma.examSupplementary.findMany({
    where: {
      ...(f.status ? { status: f.status } : {}),
      ...(f.assessmentId ? { originalAssessmentId: f.assessmentId } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
