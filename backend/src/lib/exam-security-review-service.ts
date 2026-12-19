// A32 EXM050 — security review report for a period: incidents, flags, refused access, unused approvals, withheld results, with a plain rating.
import { prisma } from "./prisma.js";
import { securityRating } from "./exam-ops-rules.js";

export async function securityReview(days = 30) {
  const since = new Date(Date.now() - Math.max(1, Math.min(days, 365)) * 86_400_000);
  const [incidentsByStatus, severe, flags, denied, unused, withheld, byKind] = await Promise.all([
    prisma.examIncident.groupBy({
      by: ["status"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    }),
    prisma.examIncidentDetail.findMany({
      where: { severity: { in: ["high", "critical"] } },
      select: { incidentId: true },
    }),
    prisma.examSessionSecurityFlag.count({
      where: { reviewedAt: null, flaggedAt: { gte: since } },
    }),
    prisma.examAccessLog.count({ where: { allowed: false, createdAt: { gte: since } } }),
    prisma.examExportRequest.count({
      where: { status: "approved", usedAt: null, createdAt: { gte: since } },
    }),
    prisma.examResultHold.count({ where: { status: "active" } }),
    prisma.examAccessLog.groupBy({
      by: ["kind"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
    }),
  ]);
  const openSevere = severe.length
    ? await prisma.examIncident.count({
        where: { id: { in: severe.map((s) => s.incidentId) }, status: { not: "resolved" } },
      })
    : 0;
  const metrics = {
    openCriticalIncidents: openSevere,
    unreviewedFlags: flags,
    deniedAccess: denied,
    unusedApprovals: unused,
    withheldResults: withheld,
  };
  return {
    days,
    since: since.toISOString(),
    metrics,
    ...securityRating(metrics),
    incidentsByStatus: incidentsByStatus.map((g) => ({ status: g.status, count: g._count._all })),
    accessByKind: byKind.map((g) => ({ kind: g.kind, count: g._count._all })),
  };
}
