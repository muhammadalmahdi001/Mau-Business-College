// A36 FIL011 — file versioning: list the kept versions and restore an older one (the live version is kept as a new history entry, so nothing is ever lost by restoring).
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { restoreProblem, nextVersionNo } from "./a36-fil-rules.js";
import { assetOf, managedAsset, metaOf, mayView, touch, type Actor } from "./file-core.js";
import { logFileAccess } from "./file-access-log-service.js";
export async function listVersions(actor: Actor, assetId: string) {
  const a = await assetOf(assetId);
  if (!(await mayView(actor, a))) return fail(403, "You don't have access to that file.");
  const m = await metaOf(assetId);
  const rows = await prisma.fileVersion.findMany({
    where: { assetId },
    orderBy: { versionNo: "desc" },
    take: 50,
  });
  return {
    live: { versionNo: m.versionNo, name: a.originalName, sizeBytes: a.sizeBytes },
    versions: rows.map((r) => ({
      versionNo: r.versionNo,
      name: r.originalName,
      sizeBytes: r.sizeBytes,
      createdAt: r.createdAt,
    })),
  };
}
export async function restoreVersion(actor: Actor, assetId: string, versionNo: number) {
  const a = await managedAsset(actor, assetId);
  const m = await metaOf(assetId);
  const rows = await prisma.fileVersion.findMany({
    where: { assetId },
    select: { versionNo: true },
  });
  const bad = restoreProblem(
    m.versionNo,
    versionNo,
    rows.map((r) => r.versionNo),
  );
  if (bad) return fail(400, bad);
  const v = (await prisma.fileVersion.findUnique({
    where: { assetId_versionNo: { assetId, versionNo } },
  }))!;
  await prisma.$transaction([
    prisma.fileVersion.create({
      data: {
        assetId,
        versionNo: m.versionNo,
        storageKey: a.storageKey,
        sha256: a.sha256,
        sizeBytes: a.sizeBytes,
        originalName: a.originalName,
        reason: `Replaced by restoring version ${versionNo}`,
        changedById: actor.id,
      },
    }),
    prisma.mediaAsset.update({
      where: { id: assetId },
      data: {
        storageKey: v.storageKey,
        sha256: v.sha256,
        sizeBytes: v.sizeBytes,
        originalName: v.originalName,
      },
    }),
    prisma.fileVersion.delete({ where: { id: v.id } }),
    prisma.fileMeta.update({
      where: { assetId },
      data: {
        versionNo: nextVersionNo(Math.max(m.versionNo, ...rows.map((r) => r.versionNo))),
        ...touch(),
      },
    }),
  ]);
  await audit(actor.id, "FILE_VERSION_RESTORED", "MediaAsset", assetId, { restored: versionNo });
  await logFileAccess(assetId, actor.id, "restore_version", true, `v${versionNo}`);
  return { assetId, restored: versionNo };
}
