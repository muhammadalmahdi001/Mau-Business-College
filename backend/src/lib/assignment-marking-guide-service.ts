// A33 ASN039 — marking-guide-based marking: an itemised guide (marks per item and guidance) per assignment; the marker awards marks per item and the total, criteria scores and late penalty are applied.
import { prisma } from "./prisma.js";
import { guideProblem, scoreGuide, type GuideItem } from "./a33-assignment-rules.js";
import { applyPenalty } from "./assignment-engine.js";
import { guideEdited } from "./marking-guide-moderation-service.js"; // A34 QA008
import { audit, fail, submissionWithAssignment, teachingAssignment } from "./a33-kit.js";

export async function saveGuide(
  assignmentId: string,
  items: GuideItem[],
  actor: { id: string; role: string },
) {
  const a = await teachingAssignment(actor, assignmentId);
  const bad = guideProblem(items, a.totalMarks);
  if (bad) fail(400, bad);
  if (await prisma.submission.count({ where: { assignmentId, gradedAt: { not: null } } }))
    fail(409, "Marking has started; changing the guide now would make earlier marks inconsistent.");
  const row = await prisma.markingGuide.upsert({
    where: { assignmentId },
    create: { assignmentId, items: items as unknown as object, updatedById: actor.id },
    update: { items: items as unknown as object, version: { increment: 1 }, updatedById: actor.id },
  });
  await audit(actor.id, "ASSIGNMENT_GUIDE_SAVED", "MarkingGuide", row.id);
  await guideEdited(assignmentId, row.version).catch(() => 0); // A34 QA008: earlier moderation no longer describes this version
  return row;
}
export const getGuide = (assignmentId: string) =>
  prisma.markingGuide.findUnique({ where: { assignmentId } });
export async function markWithGuide(
  submissionId: string,
  awards: { id: string; marks: number }[],
  feedback: string | null,
  actor: { id: string; role: string },
) {
  const s = await submissionWithAssignment(submissionId);
  await teachingAssignment(actor, s.assignment.id);
  if (s.isDraft) fail(409, "This work has not been handed in.");
  const guide = await getGuide(s.assignment.id);
  if (!guide) return fail(409, "This assignment has no marking guide yet.");
  const r = scoreGuide(guide.items as unknown as GuideItem[], awards);
  if (r.errors.length) fail(400, r.errors[0]);
  const final = s.latePenaltyPct ? applyPenalty(r.total, s.latePenaltyPct) : r.total;
  const updated = await prisma.submission.update({
    where: { id: submissionId },
    data: {
      rawScore: r.total,
      score: final,
      criteriaScores: r.rows as unknown as object,
      feedback: feedback?.trim() || s.feedback,
      gradedById: actor.id,
      gradedAt: new Date(),
      needsRegrade: false,
    },
  });
  await audit(actor.id, "ASSIGNMENT_MARKED_WITH_GUIDE", "Submission", submissionId, {
    total: r.total,
  });
  return { score: updated.score, rawScore: r.total, rows: r.rows };
}
