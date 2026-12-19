// A32 EXM041 — printing or exporting a paper needs a second person's approval; each approval is single-use and logged.
import { prisma } from "./prisma.js";
import { exportDecisionProblem, exportRequestProblem, exportUseProblem } from "./exam-ops-rules.js";
import { getExamPolicy } from "./exam-policy-service.js";
import { logExamAccess } from "./exam-access-log-service.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function requestExport(
  input: { assessmentId: string; kind: string; copies: number; reason: string },
  actorId: string,
) {
  const bad = exportRequestProblem(input, await getExamPolicy());
  if (bad) fail(400, bad);
  if (
    !(await prisma.assessment.findUnique({
      where: { id: input.assessmentId },
      select: { id: true },
    }))
  )
    fail(404, "Assessment not found.");
  const row = await prisma.examExportRequest.create({
    data: { ...input, reason: input.reason.trim(), requestedById: actorId },
  });
  await logExamAccess({
    assessmentId: input.assessmentId,
    userId: actorId,
    kind: `${input.kind}_requested`,
    detail: `${input.copies} copies`,
  });
  return row;
}
export async function decideExport(
  id: string,
  approve: boolean,
  note: string | null,
  actorId: string,
) {
  const r = await prisma.examExportRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const bad = exportDecisionProblem(r, actorId, approve, note);
  if (bad) fail(409, bad);
  const row = await prisma.examExportRequest.update({
    where: { id },
    data: {
      status: approve ? "approved" : "denied",
      decidedById: actorId,
      decisionNote: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: approve ? "EXAM_EXPORT_APPROVED" : "EXAM_EXPORT_DENIED",
      entityType: "ExamExportRequest",
      entityId: id,
    },
  });
  return row;
}
/** Called by whatever actually prints or exports; consumes the approval or refuses. */
export async function consumeExport(id: string, userId: string) {
  const r = await prisma.examExportRequest.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  const bad = exportUseProblem(r, userId, await getExamPolicy());
  if (bad) {
    await logExamAccess({
      assessmentId: r.assessmentId,
      userId,
      kind: `${r.kind}_denied`,
      detail: bad,
      allowed: false,
    });
    fail(403, bad);
  }
  const row = await prisma.examExportRequest.update({
    where: { id },
    data: { usedAt: new Date(), status: r.status === "approved" ? "used" : r.status },
  });
  await logExamAccess({
    assessmentId: r.assessmentId,
    userId,
    kind: r.kind,
    detail: `${r.copies} copies`,
  });
  return row;
}
export async function listExports(status?: string) {
  return prisma.examExportRequest.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    take: 200,
  });
}
