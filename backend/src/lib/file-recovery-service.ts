// A36 FIL027 — recoverable deletion. Deleting a file moves it to a 30-day recovery bin (hidden, unopenable, still counted against storage); the owner or an admin can recover it inside the window; a sweep erases what has expired — unless a retention hold still applies.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { purgeAfterFrom, recoverProblem, purgeable, daysLeft, underHold } from "./a36-fil-rules.js";
import { assetOf, managedAsset, metaOf, mayManage, type Actor } from "./file-core.js";
import { removeFromDisk } from "./media-storage.js";
import { logFileAccess } from "./file-access-log-service.js";
export async function softDelete(
  byUserId: string | null,
  assetId: string,
  reason?: string,
  now = new Date(),
) {
  const m = await metaOf(assetId);
  if (m.deletedAt) return m;
  if (underHold(m.retainUntil, now) && byUserId)
    return fail(
      409,
      `This file is under retention until ${m.retainUntil!.toISOString().slice(0, 10)} and can't be deleted yet.`,
    );
  const r = await prisma.fileMeta.update({
    where: { assetId },
    data: {
      deletedAt: now,
      deletedById: byUserId,
      purgeAfter: purgeAfterFrom(now),
      updatedAt: now,
    },
  });
  await audit(byUserId, "FILE_DELETED_RECOVERABLE", "MediaAsset", assetId, { reason });
  await logFileAccess(assetId, byUserId, "delete", true, reason ?? null);
  return r;
}
export async function recoverFile(actor: Actor, assetId: string, now = new Date()) {
  const a = await assetOf(assetId);
  if (!(await mayManage(actor, a))) return fail(403, "You can't recover this file.");
  const m = await metaOf(assetId);
  const bad = recoverProblem(m, now);
  if (bad) return fail(409, bad);
  const r = await prisma.fileMeta.update({
    where: { assetId },
    data: { deletedAt: null, deletedById: null, purgeAfter: null, updatedAt: now },
  });
  await audit(actor.id, "FILE_RECOVERED", "MediaAsset", assetId);
  await logFileAccess(assetId, actor.id, "recover", true);
  return r;
}
export async function recoveryBin(actor: Actor, now = new Date()) {
  const metas = await prisma.fileMeta.findMany({
    where: { deletedAt: { not: null } },
    orderBy: { deletedAt: "desc" },
    take: 300,
  });
  const assets = await prisma.mediaAsset.findMany({
    where: {
      id: { in: metas.map((m) => m.assetId) },
      ...(["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role) ? {} : { ownerUserId: actor.id }),
    },
    select: { id: true, originalName: true, sizeBytes: true, courseId: true },
  });
  const by = new Map(metas.map((m) => [m.assetId, m]));
  return assets.map((a) => ({
    ...a,
    deletedAt: by.get(a.id)!.deletedAt,
    daysLeft: daysLeft(by.get(a.id)!.purgeAfter, now),
  }));
}
export async function purgeSweep(now = new Date()) {
  const due = await prisma.fileMeta.findMany({
    where: { deletedAt: { not: null }, purgeAfter: { lte: now } },
    take: 100,
  });
  let purged = 0;
  for (const m of due) {
    if (!purgeable(m, now)) continue;
    const a = await prisma.mediaAsset.findUnique({ where: { id: m.assetId } });
    if (a) {
      const { findAssetUsage } = await import("./media-usage-db.js");
      const { isInUse } = await import("./media-usage.js");
      if (isInUse(await findAssetUsage(a.id))) {
        await prisma.fileMeta.update({
          where: { assetId: m.assetId },
          data: { purgeAfter: purgeAfterFrom(now, 7), updatedAt: now },
        });
        continue;
      }
    }
    const vers = await prisma.fileVersion.findMany({ where: { assetId: m.assetId } });
    await prisma.$transaction([
      prisma.fileVersion.deleteMany({ where: { assetId: m.assetId } }),
      prisma.fileMeta.delete({ where: { assetId: m.assetId } }),
      ...(a ? [prisma.mediaAsset.delete({ where: { id: a.id } })] : []),
    ]);
    if (a) await removeFromDisk(a.storageKey);
    for (const v of vers) await removeFromDisk(v.storageKey);
    purged++;
    await audit(null, "FILE_PURGED", "MediaAsset", m.assetId);
  }
  return { purged };
}
let timer: NodeJS.Timeout | null = null;
export function startPurgeSweep(): boolean {
  if (timer || process.env.FILE_PURGE_SWEEP_ENABLED === "false") return false;
  timer = setInterval(
    () => void purgeSweep().catch((e) => console.error("[file-purge]", e)),
    3_600_000,
  );
  timer.unref?.();
  return true;
}
export function stopPurgeSweep() {
  if (timer) clearInterval(timer);
  timer = null;
}
export { managedAsset };
