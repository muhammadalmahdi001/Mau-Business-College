// A35 COM030 — communication audit logs: every send, template change, consent change, bounce, retry, escalation and bulk decision writes a "COMM_*" line to the audit log; this service reads them back (who, what, when, the person affected), shows one person's full communication history for a data request, and exports CSV. Message bodies are not in the log.
import { prisma } from "./prisma.js";
import { csvCell } from "./a35-fdb-rules.js";
import { audit, fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "REGISTRAR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "AUDITOR"];
export async function communicationAudit(
  actor: Actor,
  f: {
    action?: string;
    entityType?: string;
    entityId?: string;
    userId?: string;
    from?: Date;
    to?: Date;
    limit?: number;
  },
) {
  if (!READ.includes(actor.role)) fail(403, "You can't read the communication audit log.");
  const rows = await prisma.auditLog.findMany({
    where: {
      action: {
        startsWith: f.action
          ? f.action.startsWith("COMM_")
            ? f.action
            : `COMM_${f.action}`
          : "COMM_",
      },
      ...(f.entityType ? { entityType: f.entityType } : {}),
      ...(f.entityId ? { entityId: f.entityId } : {}),
      ...(f.userId ? { userId: f.userId } : {}),
      ...(f.from || f.to
        ? { createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } }
        : {}),
    },
    orderBy: { createdAt: "desc" },
    take: Math.min(500, f.limit ?? 100),
  });
  return rows.map((r) => ({
    id: r.id,
    when: r.createdAt,
    by: r.userId,
    what: r.action,
    entityType: r.entityType,
    entityId: r.entityId,
    detail: r.metadata,
  }));
}
export async function personHistory(userId: string, actor: Actor) {
  if (userId !== actor.id && !READ.includes(actor.role))
    fail(403, "You can't see this person's communication history.");
  const [deliveries, consent, suppressed] = await Promise.all([
    prisma.notificationDelivery.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 300,
      select: {
        channel: true,
        title: true,
        category: true,
        priority: true,
        status: true,
        createdAt: true,
      },
    }),
    prisma.consentRecord.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { channel: true, category: true, granted: true, source: true, createdAt: true },
    }),
    prisma.user
      .findUnique({ where: { id: userId }, select: { email: true, phone: true } })
      .then((u) =>
        prisma.notificationSuppression.findMany({
          where: {
            address: { in: [u?.email?.toLowerCase(), u?.phone].filter(Boolean) as string[] },
          },
        }),
      ),
  ]);
  if (userId !== actor.id) await audit(actor.id, "COMM_HISTORY_READ", "User", userId);
  return {
    deliveries,
    consent,
    suppressed: suppressed.map((s) => ({
      channel: s.channel,
      reason: s.reason,
      since: s.createdAt,
      lifted: !!s.liftedAt,
    })),
  };
}
export async function auditCsv(actor: Actor, f: { action?: string }) {
  const rows = await communicationAudit(actor, { ...f, limit: 500 });
  const csv =
    [
      "when,by,what,entityType,entityId",
      ...rows.map((r) =>
        [r.when.toISOString(), r.by ?? "system", r.what, r.entityType, r.entityId]
          .map(csvCell)
          .join(","),
      ),
    ].join("\n") + "\n";
  await audit(actor.id, "COMM_AUDIT_EXPORTED", "AuditLog", "communication", { rows: rows.length });
  return { filename: "communication-audit.csv", csv, rows: rows.length };
}
