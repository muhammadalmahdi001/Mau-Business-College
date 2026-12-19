// A9 (STU031) — database side of the student portfolio. A23: evidence files must be the student's own uploads (PORT004),
// a competency tag must belong to the student's programme (PORT003), and a content edit sends a reviewed item back to draft (PORT012).
import { prisma } from "./prisma.js";
import {
  portfolioCreateSchema,
  portfolioFull,
  portfolioProblem,
  portfolioUpdateSchema,
  PORTFOLIO_MAX_ITEMS,
} from "./student-portfolio.js";
import { statusAfterEdit } from "./portfolio-review-rules.js";

type Result<T> = { ok: true; value: T } | { ok: false; status: number; message: string };

async function checkAttachments(
  studentId: string,
  userId: string,
  fileAssetIds: string[] | undefined,
  competencyId: string | null | undefined,
  ownItemId?: string,
): Promise<string | null> {
  const ids = [...new Set(fileAssetIds ?? [])];
  if (ids.length) {
    const assets = await prisma.mediaAsset.findMany({
      where: { id: { in: ids } },
      select: { id: true, ownerUserId: true },
    });
    if (assets.length !== ids.length || assets.some((a) => a.ownerUserId !== userId))
      return "One of the attached files is not yours or no longer exists.";
    const used = await prisma.portfolioItem.findFirst({
      where: { fileAssetIds: { hasSome: ids }, ...(ownItemId ? { id: { not: ownItemId } } : {}) },
      select: { id: true },
    });
    if (used) return "One of the attached files is already used on another portfolio item.";
  }
  if (competencyId) {
    const [student, competency] = await Promise.all([
      prisma.student.findUnique({ where: { id: studentId }, select: { programmeId: true } }),
      prisma.competency.findUnique({ where: { id: competencyId }, select: { programmeId: true } }),
    ]);
    if (!competency || competency.programmeId !== student?.programmeId)
      return "That competency is not part of your programme.";
  }
  return null;
}

export async function addPortfolioItem(
  studentId: string,
  body: unknown,
  userId?: string,
): Promise<Result<unknown>> {
  const p = portfolioCreateSchema.safeParse(body);
  if (!p.success) return { ok: false, status: 400, message: portfolioProblem(p.error) };
  if (portfolioFull(await prisma.portfolioItem.count({ where: { studentId } })))
    return {
      ok: false,
      status: 409,
      message: `Your portfolio is full (${PORTFOLIO_MAX_ITEMS} items). Remove one to add another.`,
    };
  const owner =
    userId ??
    (await prisma.student.findUnique({ where: { id: studentId }, select: { userId: true } }))
      ?.userId ??
    "";
  const bad = await checkAttachments(studentId, owner, p.data.fileAssetIds, p.data.competencyId);
  if (bad) return { ok: false, status: 400, message: bad };
  const created = await prisma.portfolioItem.create({
    data: { ...p.data, fileAssetIds: [...new Set(p.data.fileAssetIds ?? [])], studentId },
  });
  await (await import("./evidence-version-history-service.js"))
    .snapshot(created, owner)
    .catch(() => undefined); // A41 PORT008: version 1
  return { ok: true, value: created };
}

export async function editPortfolioItem(
  studentId: string,
  id: string,
  body: unknown,
  userId?: string,
): Promise<Result<unknown>> {
  const p = portfolioUpdateSchema.safeParse(body);
  if (!p.success) return { ok: false, status: 400, message: portfolioProblem(p.error) };
  const item = await prisma.portfolioItem.findUnique({ where: { id } });
  if (!item || item.studentId !== studentId)
    return { ok: false, status: 404, message: "Portfolio item not found." };
  const owner =
    userId ??
    (await prisma.student.findUnique({ where: { id: studentId }, select: { userId: true } }))
      ?.userId ??
    "";
  const bad = await checkAttachments(
    studentId,
    owner,
    p.data.fileAssetIds,
    p.data.competencyId,
    id,
  );
  if (bad) return { ok: false, status: 400, message: bad };
  const changed =
    (["title", "description", "linkUrl", "category", "competencyId"] as const).some(
      (k) => p.data[k] !== undefined && p.data[k] !== item[k],
    ) ||
    (p.data.fileAssetIds !== undefined && p.data.fileAssetIds.join() !== item.fileAssetIds.join());
  if (changed)
    await (await import("./evidence-version-history-service.js"))
      .snapshot(item, owner)
      .catch(() => undefined); // A41 PORT008: keep the content being replaced
  const reviewStatus = statusAfterEdit(item.reviewStatus, changed);
  const reset =
    reviewStatus !== item.reviewStatus && reviewStatus === "draft"
      ? { submittedAt: null, reviewedById: null, reviewedAt: null, reviewNote: null }
      : {};
  return {
    ok: true,
    value: await prisma.portfolioItem.update({
      where: { id },
      data: {
        ...p.data,
        ...(p.data.fileAssetIds ? { fileAssetIds: [...new Set(p.data.fileAssetIds)] } : {}),
        reviewStatus,
        ...reset,
      },
    }),
  };
}
