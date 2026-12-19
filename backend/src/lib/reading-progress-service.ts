// A36 LIB023 — reading-progress tracking: a reader records a page or percentage (or "done"); the first update stamps the start, reaching 100% stamps completion; a reader sees their own shelf of in-progress and finished items.
import { prisma } from "./prisma.js";
import { fail } from "./a35-kit.js";
import { progressUpdate } from "./a36-lib-rules.js";
import { resourceOf } from "./library-policy-core.js";
export async function recordProgress(
  userId: string,
  resourceId: string,
  input: { percent?: number; page?: number; totalPages?: number; done?: boolean },
  now = new Date(),
) {
  await resourceOf(resourceId);
  const prev = await prisma.readingProgress.findUnique({
    where: { userId_resourceId: { userId, resourceId } },
  });
  const next = progressUpdate(prev, input, now);
  if (typeof next === "string") return fail(400, next);
  return prisma.readingProgress.upsert({
    where: { userId_resourceId: { userId, resourceId } },
    create: {
      userId,
      resourceId,
      percent: next.percent,
      lastPage: next.lastPage,
      status: next.status,
      startedAt: next.startedAt,
      completedAt: next.completedAt,
    },
    update: {
      percent: next.percent,
      lastPage: next.lastPage ?? prev?.lastPage ?? null,
      status: next.status,
      startedAt: next.startedAt,
      completedAt: next.completedAt,
      updatedAt: now,
    },
  });
}
export async function myShelf(userId: string) {
  const rows = await prisma.readingProgress.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: 200,
  });
  const res = new Map(
    (
      await prisma.libraryResource.findMany({
        where: { id: { in: rows.map((r) => r.resourceId) } },
        select: { id: true, title: true },
      })
    ).map((r) => [r.id, r.title]),
  );
  return {
    reading: rows
      .filter((r) => r.status === "reading")
      .map((r) => ({ ...r, title: res.get(r.resourceId) })),
    done: rows
      .filter((r) => r.status === "done")
      .map((r) => ({ ...r, title: res.get(r.resourceId) })),
  };
}
export async function stopReading(userId: string, resourceId: string) {
  const r = await prisma.readingProgress.deleteMany({ where: { userId, resourceId } });
  return { removed: r.count };
}
