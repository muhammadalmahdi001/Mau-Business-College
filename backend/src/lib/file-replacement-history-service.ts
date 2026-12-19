// A36 FIL012 — replace a file's content with a newly uploaded one while every link to the file keeps working, and keep the replacement history (who, when, why, what bytes).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { MAX_VERSIONS, replaceProblem, nextVersionNo } from "./a36-fil-rules.js";
import { assetOf, managedAsset, metaOf, touch, type Actor } from "./file-core.js";
import { findAssetUsage } from "./media-usage-db.js";
import { isInUse } from "./media-usage.js";
import { removeFromDisk } from "./media-storage.js";
import { logFileAccess } from "./file-access-log-service.js";
/** `withAssetId` is a fresh upload of the new content; its bytes move onto the original file and its own row is dropped. */
export async function replaceFile(
  actor: Actor,
  assetId: string,
  withAssetId: string,
  reason: string,
) {
  const a = await managedAsset(actor, assetId);
  const b = await assetOf(withAssetId);
  const bad = replaceProblem(a, b, actor.id, actor.role);
  if (bad) return fail(400, bad);
  if (isInUse(await findAssetUsage(b.id)))
    return fail(409, "The replacement file is already in use somewhere else.");
  const meta = await metaOf(a.id);
  const bm = await prisma.fileMeta.findUnique({ where: { assetId: b.id } });
  if (bm?.scanStatus === "infected")
    return fail(422, "The replacement file was blocked by the virus scan.");
  await prisma.$transaction([
    prisma.fileVersion.create({
      data: {
        assetId: a.id,
        versionNo: meta.versionNo,
        storageKey: a.storageKey,
        sha256: a.sha256,
        sizeBytes: a.sizeBytes,
        originalName: a.originalName,
        reason: reason.slice(0, 300),
        changedById: actor.id,
      },
    }),
    prisma.mediaAsset.update({
      where: { id: a.id },
      data: {
        storageKey: b.storageKey,
        sha256: b.sha256,
        sizeBytes: b.sizeBytes,
        mimeType: b.mimeType,
        originalName: b.originalName,
      },
    }),
    prisma.fileMeta.deleteMany({ where: { assetId: b.id } }),
    prisma.mediaAsset.delete({ where: { id: b.id } }),
    prisma.fileMeta.update({
      where: { assetId: a.id },
      data: {
        versionNo: nextVersionNo(meta.versionNo),
        scanStatus: bm?.scanStatus ?? meta.scanStatus,
        ...touch(),
      },
    }),
  ]);
  const old = await prisma.fileVersion.findMany({
    where: { assetId: a.id },
    orderBy: { versionNo: "asc" },
  });
  for (const v of old.slice(0, Math.max(0, old.length - MAX_VERSIONS))) {
    await prisma.fileVersion.delete({ where: { id: v.id } });
    if (
      !(await prisma.mediaAsset.findFirst({
        where: { storageKey: v.storageKey },
        select: { id: true },
      })) &&
      !(await prisma.fileVersion.findFirst({
        where: { storageKey: v.storageKey },
        select: { id: true },
      }))
    )
      await removeFromDisk(v.storageKey);
  }
  await audit(actor.id, "FILE_REPLACED", "MediaAsset", a.id, {
    newVersion: meta.versionNo + 1,
    reason,
  });
  await logFileAccess(a.id, actor.id, "replace", true, reason);
  return { assetId: a.id, versionNo: meta.versionNo + 1 };
}
export async function replacementHistory(actor: Actor, assetId: string) {
  const a = await assetOf(assetId);
  if (a.ownerUserId !== actor.id) await managedAsset(actor, assetId);
  const m = await metaOf(assetId);
  const rows = await prisma.fileVersion.findMany({
    where: { assetId },
    orderBy: { versionNo: "desc" },
    take: 100,
  });
  return {
    current: {
      versionNo: m.versionNo,
      name: a.originalName,
      sizeBytes: a.sizeBytes,
      sha256: a.sha256,
    },
    history: rows.map((r) => ({
      versionNo: r.versionNo,
      name: r.originalName,
      sizeBytes: r.sizeBytes,
      sha256: r.sha256,
      replacedBy: r.changedById,
      replacedAt: r.createdAt,
      reason: r.reason,
    })),
  };
}
