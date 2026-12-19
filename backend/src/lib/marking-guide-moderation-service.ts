// A34 QA008 — marking-guide moderation: automatic checks on the guide (marks add up, every item described) plus a moderator's checklist. A moderated guide that is later edited is marked stale.
import { prisma } from "./prisma.js";
import { guideChecks } from "./a34-qa-rules.js";
import { audit, fail, teachingAssignment } from "./a34-kit.js";
import { decideReview, latestReview, loadSubject, markStale } from "./qa-review-core.js";

type Actor = { id: string; role: string };
export async function moderationPack(assignmentId: string) {
  const s = await loadSubject("marking_guide", assignmentId);
  const a = s.raw as { items: unknown; version: number };
  const total = (await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { totalMarks: true },
  }))!.totalMarks;
  const reviews = await prisma.qaReview.findMany({
    where: { kind: "moderation", subjectType: "marking_guide", subjectId: assignmentId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return {
    assignmentId,
    title: s.title,
    version: s.version,
    items: a.items,
    automatic: guideChecks(a.items, total),
    reviews: reviews.map((r) => ({
      id: r.id,
      status: r.status,
      reviewerId: r.reviewerId,
      version: r.subjectVersion,
      stale: r.stale,
      dueAt: r.dueAt,
      decidedAt: r.decidedAt,
      note: r.note,
    })),
  };
}
export async function submitModeration(
  reviewId: string,
  input: { checklist: Record<string, boolean>; note?: string | null },
  actor: Actor,
) {
  const r = await prisma.qaReview.findUnique({ where: { id: reviewId } });
  if (!r) return fail(404, "Review not found.");
  const pack = await moderationPack(r.subjectId);
  const out = await decideReview("moderation", reviewId, actor.id, {
    checklist: input.checklist,
    note: input.note ?? null,
    extraProblems: pack.automatic.errors,
  });
  await audit(actor.id, "QA_GUIDE_MODERATED", "QaReview", reviewId, {
    outcome: out.review.outcome,
    warnings: pack.automatic.warnings.length,
  });
  return { ...out, warnings: pack.automatic.warnings };
}
/** Status shown to the assignment's trainer: has the current guide version been moderated? */
export async function moderationStatus(assignmentId: string, actor: Actor) {
  await teachingAssignment(actor, assignmentId);
  const g = await prisma.markingGuide.findUnique({ where: { assignmentId } });
  if (!g) return { guide: false, status: "no_guide" as const };
  const last = await latestReview("moderation", "marking_guide", assignmentId);
  const status = !last
    ? "not_moderated"
    : last.stale || last.subjectVersion !== g.version
      ? "out_of_date"
      : last.outcome === "approved"
        ? "moderated"
        : "changes_requested";
  return {
    guide: true,
    version: g.version,
    status,
    lastReviewId: last?.id ?? null,
    decidedAt: last?.decidedAt ?? null,
  };
}
/** Called by saveGuide after an edit: earlier decisions no longer describe the guide. */
export const guideEdited = (assignmentId: string, newVersion: number) =>
  markStale("marking_guide", assignmentId, newVersion);
