// A36 FIL022 — bulk upload. Step 1 checks the whole manifest (types, sizes, duplicates in the batch, quota) before any byte moves; step 2 is the normal upload of each accepted file; step 3 files the finished uploads into one folder/category with shared tags and reports per-file scan and duplicate results.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import {
  validateManifest,
  normaliseTags,
  metaProblem,
  type ManifestItem,
} from "./a36-fil-rules.js";
import { enforceUpload } from "./file-quota-core.js";
import { fileIntoFolder } from "./file-folder-service.js";
import { setCategory } from "./file-categorization-service.js";
import { duplicatesOf } from "./duplicate-file-service.js";
import { assetOf, metaOf, touch, type Actor } from "./file-core.js";
import { canTeachCourse } from "./course-access.js";
export async function checkBatch(actor: Actor, items: ManifestItem[], courseId: string | null) {
  if (courseId && actor.role !== "SUPER_ADMIN" && !(await canTeachCourse(actor, courseId)))
    return fail(403, "You don't teach that course.");
  const r = validateManifest(items);
  let quotaMessage: string | null = null;
  if (r.accepted.length) {
    try {
      await enforceUpload(actor.id, courseId, r.totalBytes);
    } catch (e) {
      quotaMessage = (e as Error).message;
    }
  }
  return {
    canStart: r.ok && !quotaMessage,
    batchProblem: r.batchProblem ?? quotaMessage,
    accepted: r.accepted.map((a) => ({ name: a.name, kind: a.kind, sizeBytes: a.sizeBytes })),
    rejected: r.rejected,
    totalBytes: r.totalBytes,
    uploadTo:
      "POST /api/media/upload (one request per accepted file; X-File-Name = the encoded name)",
  };
}
export async function finishBatch(
  actor: Actor,
  assetIds: string[],
  opts: { folderId?: string | null; category?: string; tags?: string[] },
) {
  if (!assetIds.length || assetIds.length > 50)
    return fail(400, "Give between 1 and 50 uploaded files.");
  const bad = metaProblem({ category: opts.category, tags: opts.tags });
  if (bad) return fail(400, bad);
  const out = [];
  for (const id of new Set(assetIds)) {
    try {
      const a = await assetOf(id);
      if (a.ownerUserId !== actor.id && actor.role !== "SUPER_ADMIN")
        throw new Error("Not your upload.");
      const m = await metaOf(id);
      if (opts.folderId !== undefined) await fileIntoFolder(actor, id, opts.folderId);
      if (opts.category) await setCategory(actor, id, opts.category);
      if (opts.tags?.length)
        await prisma.fileMeta.update({
          where: { assetId: id },
          data: { tags: normaliseTags(opts.tags), ...touch() },
        });
      const fresh = await prisma.fileMeta.findUnique({ where: { assetId: id } });
      out.push({
        id,
        name: a.originalName,
        ok: true,
        scanStatus: fresh?.scanStatus ?? m.scanStatus,
        duplicates: (await duplicatesOf(id, actor)).length,
      });
    } catch (e) {
      out.push({ id, ok: false, reason: (e as Error).message });
    }
  }
  return {
    filed: out.filter((o) => o.ok).length,
    failed: out.filter((o) => !o.ok).length,
    files: out,
  };
}
