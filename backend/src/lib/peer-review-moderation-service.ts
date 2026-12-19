// A30 COL024 — edit own review, report a review of your work, staff moderation queue.
import { prisma } from "./prisma.js";
import { editProblem, flagProblem, moderationProblem } from "./peer-review-moderation-rules.js";

function fail(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

async function load(id: string) {
  const r = await prisma.peerReview.findUnique({
    where: { id },
    include: { submission: { select: { studentUserId: true, groupId: true, assignmentId: true } } },
  });
  if (!r) fail(404, "Review not found.");
  return r;
}

export async function editReview(
  id: string,
  actorId: string,
  input: { comment: string; score?: number | null },
) {
  const r = await load(id);
  const bad = editProblem(r, actorId, input.comment);
  if (bad) fail(r.reviewerUserId !== actorId ? 404 : 409, bad);
  return prisma.peerReview.update({
    where: { id },
    data: {
      comment: input.comment.trim(),
      ...(input.score !== undefined ? { score: input.score } : {}),
      editedAt: new Date(),
    },
    select: { id: true, comment: true, score: true, editedAt: true },
  });
}

export async function flagReview(id: string, actorId: string, reason: string) {
  const r = await load(id);
  // group hand-ins: any member may report
  let authorUserId = r.submission.studentUserId;
  if (authorUserId !== actorId && r.submission.groupId && r.submission.assignmentId) {
    const member = await prisma.assignmentGroupMember.findFirst({
      where: {
        assignmentId: r.submission.assignmentId,
        groupId: r.submission.groupId,
        studentUserId: actorId,
      },
      select: { id: true },
    });
    if (member) authorUserId = actorId;
  }
  const bad = flagProblem(
    { authorUserId, hidden: r.hidden, flaggedAt: r.flaggedAt },
    actorId,
    reason,
  );
  if (bad) fail(authorUserId !== actorId ? 404 : 409, bad);
  await prisma.peerReview.update({
    where: { id },
    data: { flaggedAt: new Date(), flagReason: reason.trim() },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "PEER_REVIEW_REPORTED",
      entityType: "PeerReview",
      entityId: id,
    },
  });
  return { ok: true };
}

export async function flaggedQueue() {
  return prisma.peerReview.findMany({
    where: { flaggedAt: { not: null }, moderatedById: null },
    orderBy: { flaggedAt: "asc" },
    take: 100,
    select: {
      id: true,
      comment: true,
      score: true,
      flagReason: true,
      flaggedAt: true,
      submissionId: true,
    },
  });
}

export async function moderate(
  id: string,
  actorId: string,
  input: { hide: boolean; note: string },
) {
  const r = await load(id);
  const bad = moderationProblem(r, input.note);
  if (bad) fail(409, bad);
  const row = await prisma.peerReview.update({
    where: { id },
    data: { hidden: input.hide, moderatedById: actorId, moderationNote: input.note.trim() },
    select: { id: true, hidden: true },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: input.hide ? "PEER_REVIEW_HIDDEN" : "PEER_REVIEW_KEPT",
      entityType: "PeerReview",
      entityId: id,
    },
  });
  return row;
}
