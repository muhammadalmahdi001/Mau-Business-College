// A39 BKP016 — disaster-recovery audit report. Reads the audit trail for backup and recovery actions in a period, adds the programme's own evidence (drills, exercises, integrity failures, access reads) and renders both a summary and a CSV the auditor can download. Nothing is stored; the AuditLog is the source of record.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { DR_AUDIT_ACTIONS, toCsv } from "./a39-bkp-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL", "QA_OFFICER"];
export async function report(actor: { id: string; role: string }, from: Date, to: Date) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  if (to <= from) return fail(400, "The end date must be after the start date.");
  if (to.getTime() - from.getTime() > 400 * 86_400_000)
    return fail(400, "Report on at most 400 days at a time.");
  const range = { gte: from, lte: to };
  const [logs, drills, exercises, accessReads] = await Promise.all([
    prisma.auditLog.findMany({
      where: { action: { in: DR_AUDIT_ACTIONS }, createdAt: range },
      orderBy: { createdAt: "asc" },
      take: 5000,
    }),
    prisma.complianceTestRecord.findMany({
      where: { family: "dr", performedAt: range },
      take: 200,
    }),
    prisma.drExercise.findMany({ where: { startedAt: range }, take: 200 }),
    prisma.backupAccessLog.count({ where: { createdAt: range } }),
  ]);
  const counts: Record<string, number> = {};
  for (const l of logs) counts[l.action] = (counts[l.action] ?? 0) + 1;
  await audit(actor.id, "BACKUP_ACCESS", "DrAuditReport", "generated", { from, to });
  return {
    from,
    to,
    entries: logs.length,
    byAction: counts,
    restoreDrills: { total: drills.length, passed: drills.filter((d) => d.passed).length },
    exercises: {
      total: exercises.length,
      closed: exercises.filter((e) => e.status === "closed").length,
      incidents: exercises.filter((e) => e.kind === "incident").length,
    },
    checksumMismatches: counts["BACKUP_CHECKSUM_MISMATCH"] ?? 0,
    backupRecordReads: accessReads,
    csv: toCsv(
      ["when", "action", "entity", "entityId", "actor"],
      logs.map((l) => [
        l.createdAt.toISOString(),
        l.action,
        l.entityType,
        l.entityId,
        l.userId ?? "system",
      ]),
    ),
  };
}
