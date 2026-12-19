// A36 FIL010 — file metadata: title, description, tags and sensitivity for every stored file. Owners and the teachers of the course edit descriptive fields; only office roles change the sensitivity label.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { metaProblem, normaliseTags } from "./a36-fil-rules.js";
import {
  assetOf,
  managedAsset,
  mayView,
  metaOf,
  touch,
  FILE_ADMIN,
  type Actor,
} from "./file-core.js";
export async function getMetadata(actor: Actor, assetId: string) {
  const a = await assetOf(assetId);
  if (!(await mayView(actor, a))) return fail(403, "You don't have access to that file.");
  const m = await metaOf(assetId);
  return {
    asset: {
      id: a.id,
      name: a.originalName,
      mimeType: a.mimeType,
      kind: a.kind,
      sizeBytes: a.sizeBytes,
      sha256: a.sha256,
      courseId: a.courseId,
      ownerUserId: a.ownerUserId,
      createdAt: a.createdAt,
    },
    meta: m,
  };
}
export async function updateMetadata(
  actor: Actor,
  assetId: string,
  patch: {
    title?: string | null;
    description?: string | null;
    tags?: string[];
    sensitivity?: string;
  },
) {
  const a = await managedAsset(actor, assetId);
  const bad = metaProblem(patch);
  if (bad) return fail(400, bad);
  if (
    patch.sensitivity !== undefined &&
    ![
      "SUPER_ADMIN",
      "ICT_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
      "QA_OFFICER",
      "EXAMINATION_OFFICER",
    ].includes(actor.role)
  )
    return fail(403, "Only office roles can change a file's sensitivity.");
  if (
    patch.sensitivity === "restricted_exam" &&
    !["SUPER_ADMIN", "EXAMINATION_OFFICER"].includes(actor.role)
  )
    return fail(403, "Only the exam office can restrict a file as an examination file.");
  await metaOf(assetId);
  const m = await prisma.fileMeta.update({
    where: { assetId },
    data: {
      ...(patch.title !== undefined ? { title: patch.title?.trim() || null } : {}),
      ...(patch.description !== undefined
        ? { description: patch.description?.trim() || null }
        : {}),
      ...(patch.tags ? { tags: normaliseTags(patch.tags) } : {}),
      ...(patch.sensitivity ? { sensitivity: patch.sensitivity } : {}),
      ...touch(),
    },
  });
  await audit(actor.id, "FILE_METADATA_UPDATED", "MediaAsset", a.id, {
    fields: Object.keys(patch),
  });
  return m;
}
export async function tagCloud(actor: Actor) {
  const where = FILE_ADMIN.includes(actor.role)
    ? {}
    : {
        assetId: {
          in: (
            await prisma.mediaAsset.findMany({
              where: { ownerUserId: actor.id },
              select: { id: true },
              take: 5000,
            })
          ).map((x) => x.id),
        },
      };
  const rows = await prisma.fileMeta.findMany({
    where: { ...where, deletedAt: null },
    select: { tags: true },
    take: 5000,
  });
  const c = new Map<string, number>();
  for (const r of rows)
    for (const t of Array.isArray(r.tags) ? (r.tags as string[]) : [])
      c.set(t, (c.get(t) ?? 0) + 1);
  return [...c.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 50)
    .map(([tag, count]) => ({ tag, count }));
}
