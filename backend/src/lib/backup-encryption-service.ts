// A39 BKP004 — encrypted backup storage. Every run is stamped encrypted yes/no with the key version used (from key-management-service); check() lists runs stored in the clear or sealed with a key older than the active one and alerts the ICT office. The platform that writes the backup does the encrypting; this service makes sure it cannot be forgotten.
import { prisma } from "./prisma.js";
import { activeUsersWithRole, audit, fail, notify } from "./a35-kit.js";
import { encryptionGap } from "./a39-bkp-rules.js";
import { versions } from "./key-management-service.js";
import { activeKey } from "./a37-sec-rules.js";
const READ = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR", "PRINCIPAL"];
export async function stamp(
  actor: { id: string; role: string },
  runId: string,
  encrypted: boolean,
  keyVersion?: number,
) {
  if (!["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role)) return fail(403, "Not allowed.");
  if (encrypted && !keyVersion) return fail(400, "Say which key version sealed the backup.");
  const r = await prisma.backupRun.findUnique({ where: { id: runId } });
  if (!r) return fail(404, "No such backup run.");
  const row = await prisma.backupRun.update({
    where: { id: runId },
    data: { encrypted, keyVersion: encrypted ? keyVersion! : null },
  });
  await audit(actor.id, "BACKUP_ENCRYPTION_CHECK", "BackupRun", runId, { encrypted, keyVersion });
  return { id: row.id, encrypted: row.encrypted, keyVersion: row.keyVersion };
}
export async function check(
  actor: { role: string } | null,
  notifyAdmins = false,
  days = 30,
  now = new Date(),
) {
  if (actor && !READ.includes(actor.role)) return fail(403, "Not allowed.");
  const active = activeKey(await versions())?.version ?? null;
  const runs = await prisma.backupRun.findMany({
    where: {
      status: "success",
      expired: false,
      startedAt: { gte: new Date(now.getTime() - days * 86_400_000) },
    },
    orderBy: { startedAt: "desc" },
    take: 500,
  });
  const gaps = runs
    .map((r) => ({ id: r.id, kind: r.kind, startedAt: r.startedAt, gap: encryptionGap(r, active) }))
    .filter((g) => g.gap);
  if (notifyAdmins && gaps.length)
    for (const u of await activeUsersWithRole("ICT_ADMIN", 5))
      await notify(
        u,
        "Backups with encryption gaps",
        `${gaps.length} recent backup(s) are unencrypted or use an old key.`,
      );
  return {
    checked: runs.length,
    activeKeyVersion: active,
    gaps: gaps.slice(0, 100),
    clean: gaps.length === 0,
  };
}
