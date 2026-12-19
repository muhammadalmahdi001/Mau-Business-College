// A40 APL007 — appeal submission deadlines. The window (days from the moment a result is released) is a learning policy the college can change (`grade.appealDays`, default 14); `stateFor*` tells a learner exactly how long they have left or how late they are, and the same value is used when the appeal is filed.
import { prisma } from "./prisma.js";
import { policy } from "./learning-policy-service.js";
import { deadlineAt, deadlineState } from "./a40-apl-rules.js";
import { fail } from "./a35-kit.js";
export const windowDays = async () => Number(await policy<number>("grade.appealDays")) || 14;
export async function stateFor(publishedAt: Date | null, now = new Date()) {
  if (!publishedAt)
    return { applicable: false as const, reason: "The result has not been released yet." };
  const days = await windowDays(),
    d = deadlineState(deadlineAt(publishedAt, days), now);
  return { applicable: true as const, windowDays: days, ...d };
}
export async function forAssessment(userId: string, assessmentId: string, now = new Date()) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { resultsPublished: true, resultsPublishedAt: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  void userId;
  return stateFor(a.resultsPublished ? a.resultsPublishedAt : null, now);
}
export async function forAssignment(userId: string, assignmentId: string, now = new Date()) {
  const s = await prisma.submission.findFirst({
    where: { assignmentId, studentUserId: userId, isDraft: false },
    orderBy: { submittedAt: "desc" },
    select: { gradedAt: true, score: true },
  });
  if (!s || s.score == null)
    return { applicable: false as const, reason: "This work has not been marked yet." };
  return stateFor(s.gradedAt, now);
}
