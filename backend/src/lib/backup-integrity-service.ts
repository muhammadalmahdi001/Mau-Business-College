// A39 BKP007 — backup integrity checks. verify() compares the checksum computed on the stored copy with the one recorded at backup time; a mismatch marks the run damaged and alerts the ICT office. sweepUnverified() lists good runs nobody has verified in 7 days.
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { sameChecksum } from "./a39-bkp-rules.js";
const ADMINS = ["SUPER_ADMIN", "ICT_ADMIN"];
export async function verify(
  actor: { id: string; role: string },
  runId: string,
  seenChecksum: string,
  now = new Date(),
) {
  if (!ADMINS.includes(actor.role)) return fail(403, "Not allowed.");
  const r = await prisma.backupRun.findUnique({ where: { id: runId } });
  if (!r) return fail(404, "No such backup run.");
  if (!r.checksum)
    return fail(
      409,
      "This run reported no checksum, so it cannot be verified. Ask the backup job to send one.",
    );
  const ok = sameChecksum(r.checksum, seenChecksum);
  await prisma.backupRun.update({
    where: { id: runId },
    data: { verifiedAt: now, verifiedOk: ok },
  });
  await audit(actor.id, ok ? "BACKUP_VERIFIED" : "BACKUP_CHECKSUM_MISMATCH", "BackupRun", runId);
  if (!ok)
    for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(
        u,
        "Backup may be damaged",
        `Run ${r.id} (${r.kind}) does not match its recorded checksum.`,
      );
  return { id: runId, ok, verifiedAt: now };
}
export async function unverified(actor: { role: string }, now = new Date(), days = 7) {
  if (![...ADMINS, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  return (
    await prisma.backupRun.findMany({
      where: {
        status: "success",
        expired: false,
        OR: [
          { verifiedAt: null },
          { verifiedAt: { lt: new Date(now.getTime() - days * 86_400_000) } },
        ],
      },
      orderBy: { startedAt: "desc" },
      take: 100,
    })
  ).map((r) => ({
    id: r.id,
    kind: r.kind,
    startedAt: r.startedAt,
    hasChecksum: !!r.checksum,
    verifiedAt: r.verifiedAt,
    verifiedOk: r.verifiedOk,
  }));
}
export async function damaged(actor: { role: string }) {
  if (![...ADMINS, "AUDITOR"].includes(actor.role)) return fail(403, "Not allowed.");
  return prisma.backupRun.findMany({
    where: { verifiedOk: false },
    orderBy: { startedAt: "desc" },
    take: 100,
  });
}
