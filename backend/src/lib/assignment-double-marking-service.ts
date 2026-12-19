// A33 ASN045 — double marking: two markers mark independently; within tolerance the mark is the average, otherwise a third marker is needed and the median is taken. The agreed mark is written to the submission.
import { prisma } from "./prisma.js";
import { doubleMarkProblem, reconcileMarks, thirdMarkResolution } from "./a33-assignment-rules.js";
import { applyPenalty } from "./assignment-engine.js";
import { audit, fail, submissionWithAssignment, teachingAssignment } from "./a33-kit.js";

export async function recordDoubleMark(
  submissionId: string,
  input: { markerNumber: number; score: number; feedback?: string | null },
  actor: { id: string; role: string },
) {
  const s = await submissionWithAssignment(submissionId);
  await teachingAssignment(actor, s.assignment.id);
  if (s.isDraft) fail(409, "This work has not been handed in.");
  const existing = await prisma.assignmentDoubleMark.findMany({ where: { submissionId } });
  const others = existing.filter((m) => m.markerNumber !== input.markerNumber);
  const bad = doubleMarkProblem({
    markerNumber: input.markerNumber,
    score: input.score,
    totalMarks: s.assignment.totalMarks,
    markerId: actor.id,
    otherMarkerId: others.find((m) => m.markerId === actor.id)?.markerId ?? null,
  });
  if (bad) fail(400, bad);
  if (input.markerNumber === 3 && existing.filter((m) => m.markerNumber <= 2).length < 2)
    fail(409, "A third mark is only needed after both markers have marked.");
  if (existing.some((m) => m.markerId === actor.id && m.markerNumber !== input.markerNumber))
    fail(409, "You have already marked this work as another marker number.");
  if (s.gradedAt) fail(409, "This work already has an agreed mark.");
  await prisma.assignmentDoubleMark.upsert({
    where: { submissionId_markerNumber: { submissionId, markerNumber: input.markerNumber } },
    create: {
      submissionId,
      markerNumber: input.markerNumber,
      markerId: actor.id,
      score: input.score,
      feedback: input.feedback?.trim() || null,
    },
    update: { markerId: actor.id, score: input.score, feedback: input.feedback?.trim() || null },
  });
  return reconcile(submissionId, actor.id);
}
export async function reconcile(submissionId: string, actorId: string) {
  const s = await submissionWithAssignment(submissionId);
  const marks = await prisma.assignmentDoubleMark.findMany({ where: { submissionId } });
  const m1 = marks.find((m) => m.markerNumber === 1),
    m2 = marks.find((m) => m.markerNumber === 2),
    m3 = marks.find((m) => m.markerNumber === 3);
  if (!m1 || !m2) return { status: "waiting" as const, have: marks.map((m) => m.markerNumber) };
  const r = reconcileMarks(m1.score, m2.score, s.assignment.totalMarks);
  let agreed = r.agreed;
  if (agreed === null && m3) agreed = thirdMarkResolution(m1.score, m2.score, m3.score);
  if (agreed === null) return { status: "needs_third" as const, gap: r.gap };
  const final = s.latePenaltyPct ? applyPenalty(agreed, s.latePenaltyPct) : agreed;
  await prisma.submission.update({
    where: { id: submissionId },
    data: {
      rawScore: agreed,
      score: final,
      gradedById: actorId,
      gradedAt: new Date(),
      feedback: [m1.feedback, m2.feedback, m3?.feedback].filter(Boolean).join("\n— ") || s.feedback,
    },
  });
  await audit(actorId, "ASSIGNMENT_DOUBLE_MARK_AGREED", "Submission", submissionId, { agreed });
  return { status: "agreed" as const, agreed, final };
}
export const doubleMarksFor = (submissionId: string) =>
  prisma.assignmentDoubleMark.findMany({
    where: { submissionId },
    orderBy: { markerNumber: "asc" },
  });
export async function disagreements(assignmentId: string) {
  const subs = await prisma.submission.findMany({
    where: { assignmentId, gradedAt: null, isDraft: false },
    select: { id: true },
  });
  const marks = await prisma.assignmentDoubleMark.findMany({
    where: { submissionId: { in: subs.map((s) => s.id) } },
  });
  const by = new Map<string, typeof marks>();
  for (const m of marks) by.set(m.submissionId, [...(by.get(m.submissionId) ?? []), m]);
  return [...by]
    .filter(
      ([, v]) =>
        v.some((x) => x.markerNumber === 1) &&
        v.some((x) => x.markerNumber === 2) &&
        !v.some((x) => x.markerNumber === 3),
    )
    .map(([id, v]) => ({
      submissionId: id,
      marks: v.map((x) => ({ n: x.markerNumber, score: x.score })),
    }));
}
