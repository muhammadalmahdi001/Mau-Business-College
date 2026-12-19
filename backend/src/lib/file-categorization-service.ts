// A36 FIL020 — file categories (lecture, reading, assessment, assignment, evidence, admin, exam, other). Set one at a time or in bulk; the exam category is the exam office's alone.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a35-kit.js";
import { CATEGORIES, categoryChangeProblem } from "./a36-fil-rules.js";
import { assetOf, mayManage, metaOf, touch, type Actor } from "./file-core.js";
export async function setCategory(actor: Actor, assetId: string, category: string) {
  const a = await assetOf(assetId);
  if (!(await mayManage(actor, a))) return fail(403, "You can't manage this file.");
  const m = await metaOf(assetId);
  const bad = categoryChangeProblem(actor.role, m.category, category);
  if (bad) return fail(400, bad);
  const r = await prisma.fileMeta.update({
    where: { assetId },
    data: {
      category,
      ...(category === "exam" ? { sensitivity: "restricted_exam" } : {}),
      ...touch(),
    },
  });
  await audit(actor.id, "FILE_CATEGORY_SET", "MediaAsset", assetId, {
    from: m.category,
    to: category,
  });
  return r;
}
export async function setCategoryBulk(actor: Actor, assetIds: string[], category: string) {
  if (assetIds.length > 100) return fail(400, "At most 100 files at a time.");
  const done: string[] = [];
  const skipped: { id: string; reason: string }[] = [];
  for (const id of new Set(assetIds)) {
    try {
      await setCategory(actor, id, category);
      done.push(id);
    } catch (e) {
      skipped.push({ id, reason: (e as Error).message });
    }
  }
  return { category, changed: done.length, skipped };
}
export async function categoryCounts(actor: Actor) {
  const ids = (
    await prisma.mediaAsset.findMany({
      where: ["SUPER_ADMIN", "ICT_ADMIN"].includes(actor.role) ? {} : { ownerUserId: actor.id },
      select: { id: true },
      take: 20_000,
    })
  ).map((x) => x.id);
  const rows = await prisma.fileMeta.groupBy({
    by: ["category"],
    where: { assetId: { in: ids }, deletedAt: null },
    _count: { _all: true },
  });
  return CATEGORIES.map((c) => ({
    category: c,
    files: rows.find((r) => r.category === c)?._count._all ?? 0,
  }));
}
