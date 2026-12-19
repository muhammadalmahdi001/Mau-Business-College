// A32 GRD036 — ties a submission's mark to an academic-integrity case: hold the result, zero it, or cap it, until the case is cleared.
import { prisma } from "./prisma.js";
import { linkProblem } from "./grade-ops-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function linkCase(
  input: { submissionId: string; caseId: string; effect: string; capPercent?: number | null },
  actorId: string,
) {
  const bad = linkProblem(input.effect, input.capPercent);
  if (bad) fail(400, bad);
  if (
    !(await prisma.submission.findUnique({
      where: { id: input.submissionId },
      select: { id: true },
    }))
  )
    fail(404, "Submission not found.");
  if (
    !(await prisma.integrityCase.findUnique({ where: { id: input.caseId }, select: { id: true } }))
  )
    fail(404, "Integrity case not found.");
  if (
    await prisma.gradeIntegrityLink.findFirst({
      where: { submissionId: input.submissionId, status: "active" },
      select: { id: true },
    })
  )
    fail(409, "This submission is already linked to a case.");
  const row = await prisma.gradeIntegrityLink.create({
    data: {
      submissionId: input.submissionId,
      caseId: input.caseId,
      effect: input.effect,
      capPercent: input.effect === "cap" ? (input.capPercent ?? null) : null,
      linkedById: actorId,
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "GRADE_LINKED_TO_INTEGRITY_CASE",
      entityType: "Submission",
      entityId: input.submissionId,
      metadata: { caseId: input.caseId, effect: input.effect },
    },
  });
  return row;
}
export async function clearLink(id: string, actorId: string) {
  const l = await prisma.gradeIntegrityLink.findUnique({ where: { id } });
  if (!l || l.status !== "active") return fail(404, "Active link not found.");
  const row = await prisma.gradeIntegrityLink.update({
    where: { id },
    data: { status: "cleared", clearedById: actorId, clearedAt: new Date() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "GRADE_INTEGRITY_LINK_CLEARED",
      entityType: "GradeIntegrityLink",
      entityId: id,
    },
  });
  return row;
}
/** The student-facing results slip asks this: is any submission of theirs for the assessment held by a case? */
export async function heldByCase(assessmentId: string, studentUserId: string): Promise<boolean> {
  const subs = await prisma.submission.findMany({
    where: { assessmentId, studentUserId },
    select: { id: true },
    take: 20,
  });
  if (subs.length === 0) return false;
  return !!(await prisma.gradeIntegrityLink.findFirst({
    where: { submissionId: { in: subs.map((s) => s.id) }, status: "active", effect: "hold" },
    select: { id: true },
  }));
}
export async function listLinks(status?: string) {
  return prisma.gradeIntegrityLink.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
