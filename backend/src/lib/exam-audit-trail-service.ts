// A32 EXM040 — one chronological exam audit trail: audit-log actions about exams plus the access log, for an assessment.
import { prisma } from "./prisma.js";

export async function examAuditTrail(assessmentId: string, limit = 200) {
  const [audit, access, incidents] = await Promise.all([
    prisma.auditLog.findMany({
      where: {
        OR: [
          { entityType: "Assessment", entityId: assessmentId },
          { action: { startsWith: "EXAM_" }, entityId: assessmentId },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    prisma.examAccessLog.findMany({
      where: { assessmentId },
      orderBy: { createdAt: "desc" },
      take: limit,
    }),
    prisma.examIncident.findMany({ where: { assessmentId }, select: { id: true } }),
  ]);
  const incidentAudit = incidents.length
    ? await prisma.auditLog.findMany({
        where: { entityType: "ExamIncident", entityId: { in: incidents.map((i) => i.id) } },
        orderBy: { createdAt: "desc" },
        take: limit,
      })
    : [];
  const rows = [
    ...audit.map((a) => ({ at: a.createdAt, source: "audit", userId: a.userId, what: a.action })),
    ...incidentAudit.map((a) => ({
      at: a.createdAt,
      source: "incident",
      userId: a.userId,
      what: a.action,
    })),
    ...access.map((a) => ({
      at: a.createdAt,
      source: "access",
      userId: a.userId,
      what: `${a.kind}${a.allowed ? "" : " (refused)"}`,
    })),
  ]
    .sort((x, y) => y.at.getTime() - x.at.getTime())
    .slice(0, limit);
  return rows;
}
