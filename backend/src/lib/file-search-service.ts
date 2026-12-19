// A36 FIL019 — file search: free text plus kind:, cat:, tag:, from:, to:, min:, max: filters, limited to what the searcher may see. Deleted files are hidden, archived ones only when asked.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { parseSearch, searchProblem, MB } from "./a36-fil-rules.js";
import { FILE_OVERSIGHT, mayView, type Actor } from "./file-core.js";
export async function searchFiles(
  actor: Actor,
  q: string,
  opts: { includeArchived?: boolean; page?: number; pageSize?: number; courseId?: string } = {},
) {
  const spec = parseSearch(q);
  const bad = searchProblem(spec);
  if (bad) return fail(400, bad);
  const where: Record<string, unknown> = {};
  if (spec.text) where.originalName = { contains: spec.text, mode: "insensitive" };
  if (spec.kind) where.kind = spec.kind;
  if (opts.courseId) where.courseId = opts.courseId;
  if (spec.from || spec.to)
    where.createdAt = {
      ...(spec.from ? { gte: spec.from } : {}),
      ...(spec.to ? { lte: spec.to } : {}),
    };
  if (spec.minMb !== undefined || spec.maxMb !== undefined)
    where.sizeBytes = {
      ...(spec.minMb !== undefined ? { gte: Math.round(spec.minMb * MB) } : {}),
      ...(spec.maxMb !== undefined ? { lte: Math.round(spec.maxMb * MB) } : {}),
    };
  if (!FILE_OVERSIGHT.includes(actor.role) && actor.role !== "TRAINER")
    where.ownerUserId = actor.id;
  const assets = await prisma.mediaAsset.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 1500,
  });
  const metas = new Map(
    (await prisma.fileMeta.findMany({ where: { assetId: { in: assets.map((a) => a.id) } } })).map(
      (m) => [m.assetId, m],
    ),
  );
  const out = [];
  for (const a of assets) {
    const m = metas.get(a.id);
    if (m?.deletedAt) continue;
    if (m?.archivedAt && !opts.includeArchived) continue;
    if (spec.category && (m?.category ?? "other") !== spec.category) continue;
    if (spec.tag && !(Array.isArray(m?.tags) ? (m!.tags as string[]) : []).includes(spec.tag))
      continue;
    if (!(await mayView(actor, a))) continue;
    out.push({
      id: a.id,
      name: a.originalName,
      kind: a.kind,
      sizeBytes: a.sizeBytes,
      courseId: a.courseId,
      category: m?.category ?? "other",
      tags: m?.tags ?? [],
      archived: !!m?.archivedAt,
      folderId: m?.folderId ?? null,
      createdAt: a.createdAt,
    });
  }
  const pageSize = Math.min(100, Math.max(1, opts.pageSize ?? 25));
  const page = Math.max(1, opts.page ?? 1);
  return {
    query: spec,
    total: out.length,
    page,
    pageSize,
    items: out.slice((page - 1) * pageSize, page * pageSize),
  };
}
