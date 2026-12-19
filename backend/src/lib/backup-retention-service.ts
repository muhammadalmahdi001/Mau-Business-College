// A39 BKP006 — backup retention. Each kind has a retention in days (from its job definitions, newest wins); sweep() marks runs past retention as expired, never touching the newest copies of a kind, and registers a matching RetentionRule so the lawful-deletion programme can see it. Dry run first.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { BACKUP_KINDS, expiredRuns } from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function policy(actor: { role: string }) {
  if (![...ADMINS, "AUDITOR", "PRINCIPAL"].includes(actor.role)) return fail(403, "Not allowed.");
  const jobs = await prisma.backupJobDefinition.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return BACKUP_KINDS.map((k) => ({
    kind: k,
    retainDays: jobs.find((j) => j.kind === k)?.retainDays ?? null,
    jobs: jobs.filter((j) => j.kind === k).length,
  }));
}
export async function setRetention(
  actor: { id: string; role: string },
  kind: string,
  retainDays: number,
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  if (!(BACKUP_KINDS as readonly string[]).includes(kind))
    return fail(400, "Kind is db, files or config.");
  if (!Number.isInteger(retainDays) || retainDays < 1 || retainDays > 3650)
    return fail(400, "Keep backups between 1 and 3650 days.");
  const n = await prisma.backupJobDefinition.updateMany({ where: { kind }, data: { retainDays } });
  if (!n.count) return fail(409, `Define a ${kind} backup job first.`);
  await prisma.retentionRule.upsert({
    where: { recordClass: `backup_${kind}` },
    create: {
      recordClass: `backup_${kind}`,
      retainDays,
      action: "expire",
      basis: "Backup retention policy (BKP006)",
      enabled: false,
      updatedById: actor.id,
    },
    update: { retainDays, updatedById: actor.id, updatedAt: new Date() },
  });
  await audit(actor.id, "BACKUP_RETENTION_SWEEP", "BackupJobDefinition", kind, { retainDays });
  return { kind, retainDays, jobsUpdated: n.count };
}
export async function sweep(
  actor: { id: string; role: string } | null,
  dryRun = true,
  now = new Date(),
) {
  if (actor && !ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const jobs = await prisma.backupJobDefinition.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const days: Record<string, number> = {};
  for (const j of jobs) if (!(j.kind in days)) days[j.kind] = j.retainDays;
  const runs = await prisma.backupRun.findMany({
    where: { expired: false, status: "success" },
    orderBy: { startedAt: "desc" },
    take: 5000,
  });
  const gone = expiredRuns(runs, days, now);
  if (!dryRun && gone.length) {
    await prisma.backupRun.updateMany({
      where: { id: { in: gone.map((r) => r.id) } },
      data: { expired: true },
    });
    await audit(actor?.id ?? null, "BACKUP_RETENTION_SWEEP", "BackupRun", "sweep", {
      expired: gone.length,
    });
  }
  return {
    dryRun,
    wouldExpire: gone.length,
    byKind: BACKUP_KINDS.map((k) => ({ kind: k, count: gone.filter((r) => r.kind === k).length })),
  };
}
