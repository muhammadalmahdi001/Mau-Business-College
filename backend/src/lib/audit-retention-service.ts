// A37 SEC027 — audit-log retention and protection. Audit logs are kept at least 7 years (policy configurable up to 20). Only entries already covered by a verified seal (A35) can ever be purged,
// never while a legal hold on "audit_logs" is open, and purging is a deliberate administrator action that is itself audited — there is no automatic deletion. status() shows what is eligible.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { auditPurgeEligible, auditRetentionProblem, MIN_AUDIT_DAYS } from "./a37-sec-rules.js";
import { ADMIN_ROLES, peek, set } from "./sec-config-core.js";
export const retentionDays = () => peek<number>("auditRetention", MIN_AUDIT_DAYS);
export async function setRetention(actor: { id: string; role: string }, days: number) {
  if (!["SUPER_ADMIN"].includes(actor.role))
    return fail(403, "Only a super administrator can change this.");
  const bad = auditRetentionProblem(days);
  if (bad) return fail(400, bad);
  await set("auditRetention", days, actor.id);
  await audit(actor.id, "AUDIT_RETENTION_SET", "SystemSetting", "sec37.auditRetention", { days });
  return { days };
}
const lastSealEnd = async () =>
  (await prisma.auditSeal.findFirst({ orderBy: { seq: "desc" }, select: { toAt: true } }))?.toAt ??
  null;
export async function status(actor: { role: string }, now = new Date()) {
  if (![...ADMIN_ROLES, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  const days = retentionDays(),
    edge = new Date(now.getTime() - days * 86_400_000),
    sealEnd = await lastSealEnd();
  const hold = await prisma.legalHold.count({
    where: { recordClass: "audit_logs", releasedAt: null },
  });
  return {
    retentionDays: days,
    retentionYears: +(days / 365).toFixed(1),
    total: await prisma.auditLog.count(),
    oldest:
      (
        await prisma.auditLog.findFirst({
          orderBy: { createdAt: "asc" },
          select: { createdAt: true },
        })
      )?.createdAt ?? null,
    olderThanRetention: await prisma.auditLog.count({ where: { createdAt: { lt: edge } } }),
    eligibleForPurge:
      sealEnd && !hold
        ? await prisma.auditLog.count({
            where: { createdAt: { lt: new Date(Math.min(edge.getTime(), sealEnd.getTime())) } },
          })
        : 0,
    legalHoldOpen: hold > 0,
    sealedUntil: sealEnd,
  };
}
export async function purge(
  actor: { id: string; role: string },
  confirm: string,
  now = new Date(),
) {
  if (actor.role !== "SUPER_ADMIN")
    return fail(403, "Only a super administrator can purge audit logs.");
  if (confirm !== "PURGE AUDIT LOGS") return fail(400, 'Type "PURGE AUDIT LOGS" to confirm.');
  const hold = await prisma.legalHold.count({
    where: { recordClass: "audit_logs", releasedAt: null },
  });
  const sealEnd = await lastSealEnd();
  if (!sealEnd) return fail(409, "Nothing is sealed yet, so nothing can be purged.");
  const edge = new Date(Math.min(now.getTime() - retentionDays() * 86_400_000, sealEnd.getTime()));
  if (
    !auditPurgeEligible(
      { createdAt: edge, sealed: true },
      new Date(edge.getTime() + retentionDays() * 86_400_000 + 1),
      retentionDays(),
      hold > 0,
    )
  )
    return fail(409, hold ? "A legal hold on audit logs is open." : "Nothing is old enough yet.");
  const r = await prisma.auditLog.deleteMany({ where: { createdAt: { lt: edge } } });
  await audit(actor.id, "AUDIT_LOGS_PURGED", "AuditLog", "purge", {
    deleted: r.count,
    before: edge.toISOString(),
  });
  return { deleted: r.count, before: edge };
}
