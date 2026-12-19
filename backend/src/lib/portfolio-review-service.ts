// A23 (PORT012, PORT016) — database side of portfolio review and evidence verification.
import { prisma } from "./prisma.js";
import {
  PORTFOLIO_REVIEW_ANY,
  currentVerification,
  reviewProblem,
  submitProblem,
  verifyProblem,
} from "./portfolio-review-rules.js";
import { mayReviewStudent } from "./evidence-rules.js";
import { taughtUnitIds } from "./curriculum-coverage-db.js";

export class PortfolioReviewError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };

const audit = (
  userId: string,
  action: string,
  entityId: string,
  metadata: Record<string, unknown>,
) =>
  prisma.auditLog
    .create({
      data: { userId, action, entityType: "PortfolioItem", entityId, metadata: metadata as object },
    })
    .catch(() => undefined);

async function loadItem(id: string) {
  const item = await prisma.portfolioItem.findUnique({
    where: { id },
    include: { student: { select: { id: true, userId: true } } },
  });
  if (!item) throw new PortfolioReviewError("Portfolio item not found.", 404);
  return item;
}

/** May this staff member see and decide this student's portfolio? A trainer must teach a unit the student is enrolled in. */
export async function reviewerMayOpen(actor: Actor, studentId: string): Promise<boolean> {
  if (PORTFOLIO_REVIEW_ANY.has(actor.role)) return true;
  if (actor.role !== "TRAINER") return false;
  const taught = await taughtUnitIds(actor.id);
  if (taught.size === 0) return false;
  const rows = await prisma.enrollment.findMany({
    where: { studentId, status: { not: "withdrawn" } },
    select: { unitId: true },
  });
  return mayReviewStudent(
    "TRAINER",
    rows.map((r) => r.unitId).filter((u): u is string => !!u),
    taught,
  );
}

export async function submitForReview(studentUserId: string, itemId: string) {
  const item = await loadItem(itemId);
  if (item.student.userId !== studentUserId)
    throw new PortfolioReviewError("Portfolio item not found.", 404);
  const problem = submitProblem({
    status: item.reviewStatus,
    description: item.description,
    linkUrl: item.linkUrl,
    fileCount: item.fileAssetIds.length,
  });
  if (problem) throw new PortfolioReviewError(problem, 409);
  const updated = await prisma.portfolioItem.update({
    where: { id: itemId },
    data: {
      reviewStatus: "submitted",
      submittedAt: new Date(),
      reviewedById: null,
      reviewedAt: null,
      reviewNote: null,
    },
  });
  await audit(studentUserId, "PORTFOLIO_SUBMITTED", itemId, { category: item.category });
  return updated;
}

/** Items waiting for review, scoped to the reviewer's students. */
export async function pendingForReviewer(actor: Actor) {
  const scope = PORTFOLIO_REVIEW_ANY.has(actor.role)
    ? {}
    : {
        student: {
          enrollments: {
            some: {
              unitId: { in: [...(await taughtUnitIds(actor.id))] },
              status: { not: "withdrawn" },
            },
          },
        },
      };
  const items = await prisma.portfolioItem.findMany({
    where: { reviewStatus: "submitted", ...scope },
    include: {
      student: { select: { id: true, fullName: true } },
      verifications: { orderBy: { createdAt: "desc" }, take: 5 },
    },
    orderBy: { submittedAt: "asc" },
    take: 100,
  });
  const assets = await prisma.mediaAsset.findMany({
    where: { id: { in: items.flatMap((i) => i.fileAssetIds) } },
    select: { id: true, originalName: true },
  });
  const nameOf = new Map(assets.map((a) => [a.id, a.originalName]));
  return items.map((i) => ({
    ...i,
    files: i.fileAssetIds.map((id) => ({ assetId: id, name: nameOf.get(id) ?? "File" })),
    verification: currentVerification(i.verifications),
  }));
}

export async function decideReview(
  actor: Actor,
  itemId: string,
  input: { decision: string; note?: string },
) {
  const item = await loadItem(itemId);
  if (!(await reviewerMayOpen(actor, item.studentId)))
    throw new PortfolioReviewError("You can only review students on your own units.", 403);
  const problem = reviewProblem({
    status: item.reviewStatus,
    decision: input.decision,
    note: input.note,
    reviewerUserId: actor.id,
    ownerUserId: item.student.userId,
  });
  if (problem)
    throw new PortfolioReviewError(problem, item.reviewStatus !== "submitted" ? 409 : 400);
  const updated = await prisma.portfolioItem.update({
    where: { id: itemId },
    data: {
      reviewStatus: input.decision,
      reviewedById: actor.id,
      reviewedAt: new Date(),
      reviewNote: input.note?.trim() || null,
    },
  });
  await audit(
    actor.id,
    input.decision === "approved" ? "PORTFOLIO_APPROVED" : "PORTFOLIO_CHANGES_REQUESTED",
    itemId,
    { studentId: item.studentId },
  );
  await prisma.notification
    .create({
      data: {
        userId: item.student.userId,
        channel: "in_app",
        sentAt: new Date(),
        title: (input.decision === "approved"
          ? `Portfolio item approved: ${item.title}`
          : `Changes requested: ${item.title}`
        ).slice(0, 120),
        body:
          input.decision === "approved"
            ? "A reviewer approved this item in your digital portfolio."
            : `A reviewer asked for changes: ${(input.note ?? "").trim().slice(0, 300)}`,
      },
    })
    .catch(() => undefined);
  return updated;
}

export async function recordVerification(
  actor: Actor,
  itemId: string,
  input: { outcome: string; method: string; note?: string },
) {
  const item = await loadItem(itemId);
  if (!(await reviewerMayOpen(actor, item.studentId)))
    throw new PortfolioReviewError(
      "You can only verify evidence from students on your own units.",
      403,
    );
  const problem = verifyProblem({
    outcome: input.outcome,
    method: input.method,
    note: input.note,
    verifierUserId: actor.id,
    ownerUserId: item.student.userId,
    hasEvidence: !!item.linkUrl || item.fileAssetIds.length > 0,
  });
  if (problem) throw new PortfolioReviewError(problem, 400);
  const row = await prisma.portfolioVerification.create({
    data: {
      itemId,
      verifierId: actor.id,
      outcome: input.outcome,
      method: input.method,
      note: input.note?.trim() || null,
    },
  });
  await audit(actor.id, "PORTFOLIO_EVIDENCE_VERIFIED", itemId, {
    outcome: input.outcome,
    method: input.method,
  });
  return row;
}

/** Verification history: the owner and permitted staff only. */
export async function verificationHistory(actor: Actor, itemId: string) {
  const item = await loadItem(itemId);
  const owner = item.student.userId === actor.id;
  if (!owner && !(await reviewerMayOpen(actor, item.studentId)))
    throw new PortfolioReviewError("Portfolio item not found.", 404);
  return prisma.portfolioVerification.findMany({
    where: { itemId },
    orderBy: { createdAt: "desc" },
  });
}
