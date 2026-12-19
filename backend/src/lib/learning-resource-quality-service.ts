// A34 QA012 — learning-resource quality review: a reviewer checks a lesson or library resource (accurate, current, copyright cleared, aligned, structured). Automatic flags: no licence on a library resource, an empty lesson, overdue lesson review.
import { prisma } from "./prisma.js";
import { audit, fail } from "./a34-kit.js";
import { decideReview, latestReview, loadSubject } from "./qa-review-core.js";

type Actor = { id: string; role: string };
type Subj = { type: string; raw: unknown };
export function resourceFlags(s: Subj, now = new Date()): string[] {
  const r = (s.raw ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  if (s.type === "library_resource") {
    if (!r.licence) out.push("no_licence_recorded");
    if (!r.fileUrl && !r.externalUrl && !r.content) out.push("no_content");
  }
  if (s.type === "lesson") {
    if (!r.contentBody && !r.contentUrl && !(Array.isArray(r.blocks) && r.blocks.length))
      out.push("empty_lesson");
    if (r.reviewDueDate && new Date(r.reviewDueDate as string) < now) out.push("review_overdue");
    if (!(r.outcomesCovered as string[] | undefined)?.length) out.push("no_outcomes_linked");
  }
  return out;
}
export async function resourcePack(subjectType: string, subjectId: string) {
  if (!["lesson", "library_resource"].includes(subjectType))
    fail(400, "Resource reviews cover lessons and library resources.");
  const s = await loadSubject(subjectType, subjectId);
  const last = await latestReview("resource_quality", subjectType, subjectId);
  return {
    subjectType,
    subjectId,
    title: s.title,
    version: s.version,
    flags: resourceFlags(s),
    lastReview: last
      ? {
          id: last.id,
          outcome: last.outcome,
          decidedAt: last.decidedAt,
          stale: last.stale || last.subjectVersion !== s.version,
        }
      : null,
  };
}
export async function submitResourceReview(
  reviewId: string,
  input: { checklist: Record<string, boolean>; note?: string | null },
  actor: Actor,
) {
  const r = await prisma.qaReview.findUnique({ where: { id: reviewId } });
  if (!r) return fail(404, "Review not found.");
  const s = await loadSubject(r.subjectType, r.subjectId);
  const flags = resourceFlags(s);
  const out = await decideReview("resource_quality", reviewId, actor.id, {
    checklist: input.checklist,
    note: input.note ?? null,
    extraProblems:
      flags.includes("no_content") || flags.includes("empty_lesson")
        ? ["the resource has no content"]
        : [],
  });
  if (r.subjectType === "lesson" && out.review.outcome === "approved")
    await prisma.lesson
      .update({ where: { id: r.subjectId }, data: { lastReviewedAt: new Date() } })
      .catch(() => undefined); // keeps the lesson's own review date in step
  await audit(actor.id, "QA_RESOURCE_REVIEWED", "QaReview", reviewId, {
    outcome: out.review.outcome,
    flags,
  });
  return { ...out, flags };
}
/** Resources in a course with no approved, current review (lessons only: library resources have no course). */
export async function unreviewedLessons(courseId: string, limit = 100) {
  const lessons = await prisma.lesson.findMany({
    where: { module: { courseId }, isPublished: true },
    select: { id: true, title: true },
    take: 1000,
  });
  const reviews = await prisma.qaReview.findMany({
    where: {
      kind: "resource_quality",
      subjectType: "lesson",
      subjectId: { in: lessons.map((l) => l.id) },
      outcome: "approved",
      stale: false,
    },
    select: { subjectId: true },
  });
  const done = new Set(reviews.map((r) => r.subjectId));
  const open = lessons.filter((l) => !done.has(l.id));
  return { published: lessons.length, unreviewed: open.length, lessons: open.slice(0, limit) };
}
