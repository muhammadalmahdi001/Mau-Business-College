// A36 LIB038 — resource version tracking: every edit to a catalogued resource first stores a snapshot of what it was (title, links, licence, metadata…); staff can list the history, see what changed, and restore an older version. The old edit path (updateResource) calls snapshotResource.
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { MAX_RESOURCE_VERSIONS, changedFields, pickSnapshot } from "./a36-lib-rules.js";
import {
  metaOfResource,
  resourceOf,
  staffOnly,
  syncMeta,
  touchMeta,
  type Actor,
} from "./library-policy-core.js";
export async function snapshotResource(
  actor: { id: string },
  r: Record<string, unknown> & { id: string },
  note?: string,
) {
  const m = await metaOfResource(r.id);
  await prisma.libraryResourceVersion
    .create({
      data: {
        resourceId: r.id,
        versionNo: m.versionNo,
        snapshot: pickSnapshot(r) as Prisma.InputJsonValue,
        note: note?.slice(0, 200) ?? null,
        changedById: actor.id,
      },
    })
    .catch(() => undefined);
  await prisma.libraryResourceMeta.update({
    where: { id: m.id },
    data: { versionNo: m.versionNo + 1, ...touchMeta() },
  });
  const all = await prisma.libraryResourceVersion.findMany({
    where: { resourceId: r.id },
    orderBy: { versionNo: "asc" },
    select: { id: true },
  });
  if (all.length > MAX_RESOURCE_VERSIONS)
    await prisma.libraryResourceVersion.deleteMany({
      where: { id: { in: all.slice(0, all.length - MAX_RESOURCE_VERSIONS).map((x) => x.id) } },
    });
}
export async function resourceVersions(actor: Actor, resourceId: string) {
  staffOnly(actor);
  const r = await resourceOf(resourceId);
  const m = await metaOfResource(resourceId);
  const rows = await prisma.libraryResourceVersion.findMany({
    where: { resourceId },
    orderBy: { versionNo: "desc" },
    take: 40,
  });
  let later: Record<string, unknown> = pickSnapshot(r as never);
  return {
    currentVersion: m.versionNo,
    versions: rows.map((v) => {
      const snap = v.snapshot as Record<string, unknown>;
      const diff = changedFields(snap, later);
      later = snap;
      return {
        versionNo: v.versionNo,
        savedAt: v.createdAt,
        by: v.changedById,
        note: v.note,
        changedInNextVersion: diff,
      };
    }),
  };
}
export async function restoreResourceVersion(actor: Actor, resourceId: string, versionNo: number) {
  staffOnly(actor);
  const r = await resourceOf(resourceId);
  const v = await prisma.libraryResourceVersion.findUnique({
    where: { resourceId_versionNo: { resourceId, versionNo } },
  });
  if (!v) return fail(404, "That version isn't in the history.");
  await snapshotResource(actor, r as never, `Before restoring version ${versionNo}`);
  const s = v.snapshot as Record<string, unknown>;
  const u = await prisma.libraryResource.update({
    where: { id: resourceId },
    data: {
      title: String(s.title ?? r.title),
      author: (s.author as string | null) ?? null,
      type: String(s.type ?? r.type),
      subject: (s.subject as string | null) ?? null,
      fileUrl: (s.fileUrl as string | null) ?? null,
      externalUrl: (s.externalUrl as string | null) ?? null,
      licence: (s.licence as string | null) ?? null,
      content: (s.content as string | null) ?? null,
      metadata: (s.metadata ?? Prisma.DbNull) as Prisma.InputJsonValue,
    },
  });
  await syncMeta(u);
  await audit(actor.id, "LIBRARY_VERSION_RESTORED", "LibraryResource", resourceId, { versionNo });
  return { restored: versionNo };
}
