// A34 QA022 — review comments: threaded comments on a reviewed item (or on one review); resolved by the author, the item's owner or a QA officer.
import { prisma } from "./prisma.js";
import { buildThreads, commentProblem, resolveProblem } from "./a34-qa-rules.js";
import { audit, fail, notify } from "./a34-kit.js";
import { loadSubject, openThreadCount, reviewOf } from "./qa-review-core.js";
export { openThreadCount };

type Actor = { id: string; role: string };
const CAN_COMMENT = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "EXAMINATION_OFFICER",
  "EXTERNAL_EXAMINER",
  "TRAINER",
  "AUDITOR",
];
async function mayParticipate(subjectType: string, subjectId: string, actor: Actor) {
  if (!CAN_COMMENT.includes(actor.role)) fail(403, "You can't comment on reviews.");
  if (
    [
      "SUPER_ADMIN",
      "REGISTRAR",
      "PRINCIPAL",
      "QA_OFFICER",
      "AUDITOR",
      "DEPARTMENT_HEAD",
      "EXAMINATION_OFFICER",
    ].includes(actor.role)
  )
    return;
  // trainers, coordinators and external examiners need a link: a review assigned to them, or an item they own
  const subject = await loadSubject(subjectType, subjectId);
  if (subject.ownerId === actor.id) return;
  if (
    await prisma.qaReview.findFirst({
      where: { subjectType, subjectId, reviewerId: actor.id },
      select: { id: true },
    })
  )
    return;
  fail(403, "You can comment only on items you own or are asked to review.");
}
export async function addComment(
  input: {
    subjectType: string;
    subjectId: string;
    reviewId?: string | null;
    parentId?: string | null;
    body: string;
  },
  actor: Actor,
) {
  const bad = commentProblem(input.body);
  if (bad) fail(400, bad);
  const subject = await loadSubject(input.subjectType, input.subjectId);
  await mayParticipate(input.subjectType, input.subjectId, actor);
  if (input.reviewId) {
    const r = await reviewOf(input.reviewId);
    if (r.subjectType !== subject.type || r.subjectId !== subject.id)
      fail(400, "That review is about a different item.");
  }
  let parent: {
    authorId: string;
    parentId: string | null;
    subjectId: string;
    subjectType: string;
  } | null = null;
  if (input.parentId) {
    parent = await prisma.reviewComment.findUnique({ where: { id: input.parentId } });
    if (!parent || parent.subjectId !== subject.id || parent.subjectType !== subject.type)
      return fail(404, "The comment you are replying to was not found.");
    if (parent.parentId) fail(400, "Reply to the first comment of a thread.");
  }
  const row = await prisma.reviewComment.create({
    data: {
      subjectType: subject.type,
      subjectId: subject.id,
      reviewId: input.reviewId ?? null,
      authorId: actor.id,
      body: input.body.trim(),
      parentId: input.parentId ?? null,
    },
  });
  const toNotify = new Set<string>();
  if (parent && parent.authorId !== actor.id) toNotify.add(parent.authorId);
  if (subject.ownerId && subject.ownerId !== actor.id) toNotify.add(subject.ownerId);
  for (const u of toNotify)
    await notify(u, `New review comment: ${subject.title}`, input.body.trim().slice(0, 140));
  await audit(actor.id, "QA_REVIEW_COMMENT_ADDED", "ReviewComment", row.id, {
    subjectType: subject.type,
    subjectId: subject.id,
  });
  return row;
}
export async function threadsFor(
  subjectType: string,
  subjectId: string,
  actor: Actor,
  reviewId?: string,
) {
  await mayParticipate(subjectType, subjectId, actor);
  return buildThreads(
    await prisma.reviewComment.findMany({
      where: { subjectType, subjectId, ...(reviewId ? { reviewId } : {}) },
      orderBy: { createdAt: "asc" },
      take: 1000,
    }),
  );
}
export async function resolveThread(commentId: string, actor: Actor) {
  const c = await prisma.reviewComment.findUnique({ where: { id: commentId } });
  if (!c) return fail(404, "Comment not found.");
  const subject = await loadSubject(c.subjectType, c.subjectId);
  const bad = resolveProblem(c, actor.id, subject.ownerId, actor.role);
  if (bad) fail(403, bad);
  const row = await prisma.reviewComment.update({
    where: { id: c.id },
    data: { resolvedAt: new Date(), resolvedById: actor.id },
  });
  await audit(actor.id, "QA_REVIEW_THREAD_RESOLVED", "ReviewComment", c.id);
  return row;
}
