// A36 FIL025 — file archival. Archived files drop out of normal search and folder lists but stay downloadable by people who could already open them; they can be brought back. Deleted files must be recovered before they can be archived.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { archiveProblem } from "./a36-fil-rules.js";
import { managedAsset, metaOf, touch, type Actor } from "./file-core.js";
import { logFileAccess } from "./file-access-log-service.js";
export async function archiveFile(actor: Actor, assetId: string, reason?: string) {
  const a = await managedAsset(actor, assetId);
  const m = await metaOf(assetId);
  const bad = archiveProblem(m, false);
  if (bad) return fail(409, bad);
  const r = await prisma.fileMeta.update({
    where: { assetId },
    data: { archivedAt: new Date(), ...touch() },
  });
  await audit(actor.id === "system" ? null : actor.id, "FILE_ARCHIVED", "MediaAsset", a.id, {
    reason,
  });
  await logFileAccess(
    a.id,
    actor.id === "system" ? null : actor.id,
    "archive",
    true,
    reason ?? null,
  );
  return r;
}
export async function unarchiveFile(actor: Actor, assetId: string) {
  const a = await managedAsset(actor, assetId);
  const m = await metaOf(assetId);
  const bad = archiveProblem(m, true);
  if (bad) return fail(409, bad);
  const r = await prisma.fileMeta.update({
    where: { assetId },
    data: {
      archivedAt: null,
      retainUntil: m.retainUntil && m.retainUntil < new Date() ? null : m.retainUntil,
      ...touch(),
    },
  });
  await audit(actor.id, "FILE_UNARCHIVED", "MediaAsset", a.id);
  await logFileAccess(a.id, actor.id, "unarchive", true);
  return r;
}
export async function archivedFiles(actor: Actor, courseId?: string) {
  const metas = await prisma.fileMeta.findMany({
    where: { archivedAt: { not: null }, deletedAt: null },
    orderBy: { archivedAt: "desc" },
    take: 300,
  });
  const assets = await prisma.mediaAsset.findMany({
    where: {
      id: { in: metas.map((m) => m.assetId) },
      ...(["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role) ? {} : { ownerUserId: actor.id }),
      ...(courseId ? { courseId } : {}),
    },
    select: { id: true, originalName: true, kind: true, sizeBytes: true, courseId: true },
  });
  const when = new Map(metas.map((m) => [m.assetId, m.archivedAt]));
  return assets.map((a) => ({ ...a, archivedAt: when.get(a.id) }));
}
