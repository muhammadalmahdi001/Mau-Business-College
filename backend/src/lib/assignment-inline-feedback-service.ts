// A33 ASN040 — inline feedback: comments anchored to a span of the student's written answer; the student sees them once grades are visible, and can mark them resolved.
import { prisma } from "./prisma.js";
import { inlineCommentProblem, quoteOf } from "./a33-assignment-rules.js";
import { audit, fail, submissionWithAssignment, teachingAssignment } from "./a33-kit.js";

export async function addInlineComment(
  submissionId: string,
  input: { start: number; end: number; comment: string },
  actor: { id: string; role: string },
) {
  const s = await submissionWithAssignment(submissionId);
  await teachingAssignment(actor, s.assignment.id);
  const bad = inlineCommentProblem(
    s.textAnswer,
    input.start,
    input.end,
    input.comment,
    await prisma.assignmentInlineComment.count({ where: { submissionId } }),
  );
  if (bad) fail(400, bad);
  const row = await prisma.assignmentInlineComment.create({
    data: {
      submissionId,
      startOffset: input.start,
      endOffset: input.end,
      quote: quoteOf(s.textAnswer!, input.start, input.end),
      comment: input.comment.trim(),
      authorId: actor.id,
    },
  });
  await audit(actor.id, "ASSIGNMENT_INLINE_COMMENT", "AssignmentInlineComment", row.id);
  return row;
}
export async function removeInlineComment(id: string, actor: { id: string; role: string }) {
  const c = await prisma.assignmentInlineComment.findUnique({ where: { id } });
  if (!c) return fail(404, "Comment not found.");
  if (c.authorId !== actor.id && !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role))
    fail(403, "Only the author can remove a comment.");
  await prisma.assignmentInlineComment.delete({ where: { id } });
  return { ok: true };
}
export async function commentsFor(submissionId: string, viewer: { id: string; role: string }) {
  const s = await submissionWithAssignment(submissionId);
  const staff = viewer.role !== "STUDENT";
  if (!staff) {
    if (s.studentUserId !== viewer.id) fail(403, "This is not your submission.");
    if (!s.gradedAt || (s.assignment.holdGrades && !s.assignment.gradesReleasedAt)) return [];
  }
  return prisma.assignmentInlineComment.findMany({
    where: { submissionId },
    orderBy: { startOffset: "asc" },
  });
}
export async function resolveComment(id: string, userId: string, resolved: boolean) {
  const c = await prisma.assignmentInlineComment.findUnique({
    where: { id },
    select: { submissionId: true },
  });
  if (!c) return fail(404, "Comment not found.");
  const s = await prisma.submission.findUnique({
    where: { id: c.submissionId },
    select: { studentUserId: true },
  });
  if (s?.studentUserId !== userId) fail(403, "Only the student can mark a comment as dealt with.");
  return prisma.assignmentInlineComment.update({ where: { id }, data: { resolved } });
}
