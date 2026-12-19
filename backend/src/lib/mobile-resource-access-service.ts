// A43 MOB005 — mobile resource access: lists a course's downloadable files (lesson media and attachments) with size, type, whether they work offline and a data-cost hint, newest first, with search.
import { prisma } from "./prisma.js";
import { courseLessonRows } from "./a43-mob-core.js";
import { mustSeeCourse } from "./a43-mob-access.js";
import type { Actor } from "./a43-kit.js";
const label = (b: number) =>
  b < 1_048_576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1_048_576).toFixed(1)} MB`;
export async function list(actor: Actor, courseId: string, q?: string, kind?: string) {
  await mustSeeCourse(actor, courseId);
  const { ls } = await courseLessonRows(courseId);
  const ids = ls.map((l) => l.mediaAssetId).filter((x): x is string => !!x);
  const assets = await prisma.mediaAsset.findMany({
    where: {
      id: { in: ids },
      ...(kind ? { kind } : {}),
      ...(q ? { originalName: { contains: q, mode: "insensitive" } } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return assets.map((a) => {
    const l = ls.find((x) => x.mediaAssetId === a.id);
    return {
      id: a.id,
      name: a.originalName,
      kind: a.kind,
      mimeType: a.mimeType,
      sizeBytes: a.sizeBytes,
      size: label(a.sizeBytes),
      lessonId: l?.id,
      lessonTitle: l?.title,
      offlineOk: a.kind !== "video" || a.sizeBytes < 60 * 1_048_576,
      dataWarning: a.sizeBytes > 20 * 1_048_576 ? "Large file: use Wi-Fi if you can." : null,
      url: `/api/media/${a.id}/url`,
    };
  });
}
export async function totals(actor: Actor, courseId: string) {
  const r = await list(actor, courseId);
  const by: Record<string, { count: number; bytes: number }> = {};
  for (const x of r) {
    const b = (by[x.kind] ??= { count: 0, bytes: 0 });
    b.count++;
    b.bytes += x.sizeBytes;
  }
  return { files: r.length, bytes: r.reduce((s, x) => s + x.sizeBytes, 0), by };
}
