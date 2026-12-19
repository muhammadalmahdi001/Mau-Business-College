// A34 QA009 — rubric review: automatic checks on an assignment's rubric (criteria add up to the total, described, balanced) plus a reviewer's checklist; an edited rubric makes the earlier review stale.
import { prisma } from "./prisma.js";
import { rubricProblems } from "./a34-qa-rules.js";
import { audit, fail, teachingAssignment } from "./a34-kit.js";
import { decideReview, latestReview, loadSubject, markStale } from "./qa-review-core.js";

type Actor = { id: string; role: string };
export async function rubricPack(assignmentId: string) {
  const s = await loadSubject("rubric", assignmentId);
  const a = s.raw as { rubricCriteria: unknown; totalMarks: number };
  return {
    assignmentId,
    title: s.title,
    version: s.version,
    criteria: a.rubricCriteria,
    automatic: rubricProblems(a.rubricCriteria, a.totalMarks),
    reviews: await prisma.qaReview.findMany({
      where: { kind: "rubric", subjectType: "rubric", subjectId: assignmentId },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
  };
}
export async function submitRubricReview(
  reviewId: string,
  input: { checklist: Record<string, boolean>; note?: string | null },
  actor: Actor,
) {
  const r = await prisma.qaReview.findUnique({ where: { id: reviewId } });
  if (!r) return fail(404, "Review not found.");
  const pack = await rubricPack(r.subjectId);
  const out = await decideReview("rubric", reviewId, actor.id, {
    checklist: input.checklist,
    note: input.note ?? null,
    extraProblems: pack.automatic.errors,
  });
  await audit(actor.id, "QA_RUBRIC_REVIEWED", "QaReview", reviewId, {
    outcome: out.review.outcome,
  });
  return { ...out, warnings: pack.automatic.warnings };
}
export async function rubricReviewStatus(assignmentId: string, actor: Actor) {
  await teachingAssignment(actor, assignmentId);
  const s = await loadSubject("rubric", assignmentId).catch(() => null);
  if (!s) return { rubric: false, status: "no_rubric" as const };
  const last = await latestReview("rubric", "rubric", assignmentId);
  return {
    rubric: true,
    status: !last
      ? "not_reviewed"
      : last.subjectVersion !== s.version
        ? "out_of_date"
        : last.outcome === "approved"
          ? "reviewed"
          : "changes_requested",
    decidedAt: last?.decidedAt ?? null,
  };
}
/** Called after the rubric of an assignment is edited. */
export async function rubricEdited(assignmentId: string) {
  const s = await loadSubject("rubric", assignmentId).catch(() => null);
  return s ? markStale("rubric", assignmentId, s.version) : 0;
}
