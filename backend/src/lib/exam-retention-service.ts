// A32 EXM049 — retention: dry-run shows what is past policy; a real run deletes old access logs only. Closed incidents are never deleted here (counted for review).
import { prisma } from "./prisma.js";
import { retentionCutoff, retentionSummary } from "./exam-ops-rules.js";
import { getExamPolicy } from "./exam-policy-service.js";

export async function runRetention(dryRun: boolean, actorId: string) {
  const p = await getExamPolicy();
  const now = new Date();
  const logCut = retentionCutoff(now, p.accessLogRetentionMonths);
  const incCut = retentionCutoff(now, p.incidentRetentionMonths);
  const [accessLogs, closedIncidents] = await Promise.all([
    prisma.examAccessLog.count({ where: { createdAt: { lt: logCut } } }),
    prisma.examIncident.count({ where: { status: "resolved", resolvedAt: { lt: incCut } } }),
  ]);
  const summary = { ...retentionSummary({ accessLogs, closedIncidents }, p, now), deleted: 0 };
  if (!dryRun && accessLogs > 0)
    summary.deleted = (
      await prisma.examAccessLog.deleteMany({ where: { createdAt: { lt: logCut } } })
    ).count;
  await prisma.examRetentionRun.create({
    data: { ranById: actorId, dryRun, cutoff: logCut, summary: summary as object },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: dryRun ? "EXAM_RETENTION_DRY_RUN" : "EXAM_RETENTION_RUN",
      entityType: "ExamRetentionRun",
      entityId: "exam",
      metadata: summary as object,
    },
  });
  return summary;
}
export async function retentionHistory() {
  return prisma.examRetentionRun.findMany({ orderBy: { createdAt: "desc" }, take: 30 });
}
