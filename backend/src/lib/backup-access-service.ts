// A39 BKP005 — backup access controls. Only named roles may see backup records, only the ICT office sees storage locations (everyone else gets a masked path), and every read is written to BackupAccessLog so the auditor can see who looked.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { BACKUP_LOCATION_READERS, BACKUP_READERS, maskLocation } from "./a39-bkp-rules.js";
export async function readRuns(actor: { id: string; role: string }, take = 50) {
  if (!BACKUP_READERS.includes(actor.role)) {
    await prisma.backupAccessLog
      .create({ data: { actorId: actor.id, role: actor.role, action: "denied" } })
      .catch(() => undefined);
    return fail(403, "You may not view backup records.");
  }
  const rows = await prisma.backupRun.findMany({
    orderBy: { startedAt: "desc" },
    take: Math.min(take, 200),
  });
  await prisma.backupAccessLog.create({
    data: {
      actorId: actor.id,
      role: actor.role,
      action: "read_runs",
      detail: `${rows.length} rows`,
    },
  });
  await audit(actor.id, "BACKUP_ACCESS", "BackupRun", "list", { rows: rows.length });
  return rows.map((r) => ({
    ...r,
    location: maskLocation(r.location, actor.role),
    reportedBy: BACKUP_LOCATION_READERS.includes(actor.role) ? r.reportedBy : "hidden",
  }));
}
export async function accessLog(actor: { role: string }, take = 100) {
  if (!["SUPER_ADMIN", "AUDITOR", "ICT_ADMIN"].includes(actor.role))
    return fail(403, "Not allowed.");
  return prisma.backupAccessLog.findMany({
    orderBy: { createdAt: "desc" },
    take: Math.min(take, 500),
  });
}
export const policy = () => ({
  mayView: BACKUP_READERS,
  maySeeLocations: BACKUP_LOCATION_READERS,
  everyReadLogged: true,
});
