// A41 PORT008 — evidence version history. Every content change to a portfolio item (title, description, link, files) keeps the previous content as a numbered version; the owner and the reviewing staff can list versions, compare any two and restore an earlier one (restoring is itself a new version). Called from the item edit path before the update is written.
import { prisma } from "./prisma.js";
import { changedFields, diffVersions } from "./a41-port-rules.js";
import { audit, fail, type Actor } from "./a41-kit.js";
import { itemOf, mayReview } from "./portfolio-kit.js";
type Snap = {
  id: string;
  title: string;
  description: string | null;
  linkUrl: string | null;
  fileAssetIds: string[];
};
export async function snapshot(item: Snap, changedById: string) {
  const last = await prisma.portfolioItemVersion.findFirst({
    where: { itemId: item.id },
    orderBy: { version: "desc" },
  });
  if (
    last &&
    !changedFields(
      {
        title: last.title,
        description: last.description,
        linkUrl: last.linkUrl,
        fileAssetIds: last.fileAssetIds,
      },
      item,
    ).length
  )
    return last;
  return prisma.portfolioItemVersion.create({
    data: {
      itemId: item.id,
      version: (last?.version ?? 0) + 1,
      title: item.title,
      description: item.description,
      linkUrl: item.linkUrl,
      fileAssetIds: item.fileAssetIds,
      changedById,
    },
  });
}
async function allowed(actor: Actor, itemId: string) {
  const it = await itemOf(itemId);
  if (it.student.userId !== actor.id && !(await mayReview(actor, it.studentId)))
    return fail(403, "Not allowed.");
  return it;
}
export async function list(actor: Actor, itemId: string) {
  await allowed(actor, itemId);
  return (
    await prisma.portfolioItemVersion.findMany({
      where: { itemId },
      orderBy: { version: "desc" },
      take: 100,
    })
  ).map((v) => ({
    version: v.version,
    title: v.title,
    at: v.createdAt,
    changedById: v.changedById,
    files: (v.fileAssetIds as string[]).length,
  }));
}
export async function compare(actor: Actor, itemId: string, a: number, b: number) {
  await allowed(actor, itemId);
  const [x, y] = await Promise.all(
    [a, b].map((version) =>
      prisma.portfolioItemVersion.findUnique({ where: { itemId_version: { itemId, version } } }),
    ),
  );
  if (!x || !y) return fail(404, "Version not found.");
  const [older, newer] = x.version < y.version ? [x, y] : [y, x];
  return {
    from: older.version,
    to: newer.version,
    changes: diffVersions(
      {
        title: older.title,
        description: older.description,
        linkUrl: older.linkUrl,
        fileAssetIds: older.fileAssetIds,
      },
      {
        title: newer.title,
        description: newer.description,
        linkUrl: newer.linkUrl,
        fileAssetIds: newer.fileAssetIds,
      },
    ),
  };
}
export async function restore(actor: Actor, itemId: string, version: number) {
  const it = await itemOf(itemId);
  if (it.student.userId !== actor.id) return fail(403, "Only the owner can restore a version.");
  if (it.reviewStatus === "submitted")
    return fail(409, "This item is waiting for review; wait for the decision first.");
  const v = await prisma.portfolioItemVersion.findUnique({
    where: { itemId_version: { itemId, version } },
  });
  if (!v) return fail(404, "Version not found.");
  await snapshot(it, actor.id);
  const upd = await prisma.portfolioItem.update({
    where: { id: itemId },
    data: {
      title: v.title,
      description: v.description,
      linkUrl: v.linkUrl,
      fileAssetIds: v.fileAssetIds as string[],
      ...(it.reviewStatus === "approved"
        ? {
            reviewStatus: "draft",
            submittedAt: null,
            reviewedById: null,
            reviewedAt: null,
            reviewNote: null,
          }
        : {}),
    },
  });
  await snapshot(upd, actor.id);
  await audit(actor.id, "PORTFOLIO_VERSION_RESTORED", "PortfolioItem", itemId, { version });
  return upd;
}
