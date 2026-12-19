// A36 FIL018 — duplicate-file detection by SHA-256 + size. After each upload the owner is told about identical files already stored; staff can see all duplicate groups and the space they waste.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { groupDuplicates, wastedBytes } from "./a36-fil-rules.js";
import { assetOf, FILE_OVERSIGHT, type Actor } from "./file-core.js";
export async function duplicatesOf(assetId: string, viewer?: Actor) {
  const a = await assetOf(assetId);
  if (!a.sha256) return [];
  const rows = await prisma.mediaAsset.findMany({
    where: { sha256: a.sha256, sizeBytes: a.sizeBytes, id: { not: a.id } },
    select: { id: true, originalName: true, ownerUserId: true, courseId: true, createdAt: true },
    take: 20,
  });
  return viewer && !FILE_OVERSIGHT.includes(viewer.role)
    ? rows.filter((r) => r.ownerUserId === viewer.id).map((r) => ({ ...r }))
    : rows;
}
export async function duplicateReport(actor: Actor, courseId?: string) {
  if (!FILE_OVERSIGHT.includes(actor.role) && actor.role !== "TRAINER")
    return fail(403, "Not allowed.");
  const rows = await prisma.mediaAsset.findMany({
    where: {
      sha256: { not: null },
      ...(actor.role === "TRAINER" ? { ownerUserId: actor.id } : {}),
      ...(courseId ? { courseId } : {}),
    },
    select: {
      id: true,
      originalName: true,
      sha256: true,
      sizeBytes: true,
      ownerUserId: true,
      courseId: true,
    },
    take: 20_000,
  });
  const groups = groupDuplicates(rows);
  return {
    groups: groups
      .slice(0, 100)
      .map((g) =>
        g.map((r) => ({
          id: r.id,
          name: r.originalName,
          owner: r.ownerUserId,
          courseId: r.courseId,
          sizeBytes: r.sizeBytes,
        })),
      ),
    groupCount: groups.length,
    wastedBytes: wastedBytes(groups),
  };
}
