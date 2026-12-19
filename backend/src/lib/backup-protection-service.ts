// A36 SEC035 — backup protection. Each backup set is recorded with its SHA-256, whether it is encrypted and whether an off-site copy exists; "verify" compares a checksum computed on the stored copy with the recorded one. The protection report names every gap (unencrypted, no off-site copy, never verified, damaged, newest backup too old), and a daily check alerts ICT when the newest backup is stale. Taking the backup itself is done by the hosting platform, not the app.
import { prisma } from "./prisma.js";
import { audit, fail, notify, activeUsersWithRole } from "./a35-kit.js";
import {
  MAX_BACKUP_AGE_HOURS,
  backupProblem,
  checksumMatches,
  protectionGaps,
} from "./a36-sec-rules.js";
const TEAM = ["ICT_ADMIN", "SUPER_ADMIN"];
const READ = [...TEAM, "AUDITOR", "PRINCIPAL"];
const need = (a: { role: string }) => {
  if (!TEAM.includes(a.role)) fail(403, "Only the ICT office can record backups.");
};
export async function record(
  actor: { id: string; role: string },
  b: {
    name: string;
    takenAt: Date;
    location: string;
    sizeBytes?: number;
    sha256: string;
    encrypted: boolean;
    offsite: boolean;
  },
  now = new Date(),
) {
  need(actor);
  const bad = backupProblem(b, now);
  if (bad) return fail(400, bad);
  const row = await prisma.backupRecord.create({
    data: {
      name: b.name.trim(),
      takenAt: b.takenAt,
      location: b.location.trim(),
      sizeBytes: Math.max(0, Math.floor(b.sizeBytes ?? 0)),
      sha256: b.sha256.toLowerCase(),
      encrypted: b.encrypted,
      offsite: b.offsite,
      recordedById: actor.id,
    },
  });
  await audit(actor.id, "BACKUP_RECORDED", "BackupRecord", row.id, {
    encrypted: b.encrypted,
    offsite: b.offsite,
  });
  return { ...row, gaps: protectionGaps(row, now) };
}
export async function verify(
  actor: { id: string; role: string },
  id: string,
  seenSha256: string,
  now = new Date(),
) {
  need(actor);
  const b =
    (await prisma.backupRecord.findUnique({ where: { id } })) ?? fail(404, "Backup not found.");
  const ok = checksumMatches(b.sha256, seenSha256);
  const row = await prisma.backupRecord.update({
    where: { id },
    data: { verifiedAt: now, verifiedChecksum: ok },
  });
  await audit(actor.id, ok ? "BACKUP_VERIFIED" : "BACKUP_CHECKSUM_MISMATCH", "BackupRecord", id);
  if (!ok)
    for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(
        u,
        "Backup checksum mismatch",
        `${b.name} does not match its recorded checksum. The copy may be damaged.`,
      );
  return { ...row, gaps: protectionGaps(row, now) };
}
export async function report(actor: { role: string }, now = new Date()) {
  if (!READ.includes(actor.role)) return fail(403, "Not allowed.");
  const rows = await prisma.backupRecord.findMany({ orderBy: { takenAt: "desc" }, take: 30 });
  const latest = rows[0];
  const list = rows.map((b) => ({
    id: b.id,
    name: b.name,
    takenAt: b.takenAt,
    encrypted: b.encrypted,
    offsite: b.offsite,
    verifiedChecksum: b.verifiedChecksum,
    gaps: protectionGaps(b, now),
  }));
  return {
    latest: latest ? list[0] : null,
    protected: !!latest && list[0].gaps.length === 0,
    hoursSinceLatest: latest
      ? Math.round((now.getTime() - latest.takenAt.getTime()) / 3_600_000)
      : null,
    maxAgeHours: MAX_BACKUP_AGE_HOURS,
    recent: list,
  };
}
export async function staleCheck(now = new Date()) {
  const latest = await prisma.backupRecord.findFirst({ orderBy: { takenAt: "desc" } });
  const stale =
    !latest || now.getTime() - latest.takenAt.getTime() > MAX_BACKUP_AGE_HOURS * 3_600_000;
  if (stale)
    for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(
        u,
        "No recent backup recorded",
        `The newest recorded backup is ${latest ? "older than " + MAX_BACKUP_AGE_HOURS + " hours" : "missing"}.`,
      );
  return { stale };
}
export async function latestAgeMinutes(now = new Date()) {
  const l = await prisma.backupRecord.findFirst({
    orderBy: { takenAt: "desc" },
    select: { takenAt: true },
  });
  return l ? Math.round((now.getTime() - l.takenAt.getTime()) / 60_000) : null;
}
let timer: NodeJS.Timeout | null = null;
export const startBackupCheck = () => {
  if (timer) return;
  timer = setInterval(() => void staleCheck().catch(() => undefined), 86_400_000);
  timer.unref?.();
};
export const stopBackupCheck = () => {
  if (timer) clearInterval(timer);
  timer = null;
};
