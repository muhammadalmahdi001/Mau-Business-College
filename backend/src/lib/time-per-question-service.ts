// A34 QUIZ049 — time-per-question analysis: the draft autosave sends how long the learner spent on each question; staff see medians, stalls and rushed answers.
import { prisma } from "./prisma.js";
import { cleanTimings, timingAnalysis } from "./a34-quiz-rules.js";
import { teachingAssessment } from "./a34-kit.js";

type Actor = { id: string; role: string };
/** Called by the draft-save endpoint with seconds spent since the previous save, per question. Adds to the running total for this sitting. */
export async function recordTimings(input: {
  assessmentId: string;
  studentUserId: string;
  sittingStartedAt: Date;
  deltas: Record<string, number>;
}) {
  const ids = Object.keys(input.deltas);
  if (!ids.length) return { recorded: 0 };
  const real = await prisma.question.findMany({
    where: {
      id: { in: ids.slice(0, 600) },
      unit: { courses: { some: { assessments: { some: { id: input.assessmentId } } } } },
    },
    select: { id: true },
  }); // only this quiz's unit's questions
  const clean = cleanTimings(input.deltas, new Set(real.map((r) => r.id)));
  const key = input.sittingStartedAt.toISOString();
  for (const [questionId, seconds] of Object.entries(clean)) {
    const where = {
      assessmentId_studentUserId_questionId_attemptKey: {
        assessmentId: input.assessmentId,
        studentUserId: input.studentUserId,
        questionId,
        attemptKey: key,
      },
    };
    const cur = await prisma.questionTiming.findUnique({ where });
    if (cur)
      await prisma.questionTiming.update({
        where,
        data: { seconds: cur.seconds + seconds, visits: cur.visits + 1, updatedAt: new Date() },
      });
    else
      await prisma.questionTiming.create({
        data: {
          assessmentId: input.assessmentId,
          studentUserId: input.studentUserId,
          questionId,
          attemptKey: key,
          seconds,
          visits: 1,
        },
      });
  }
  return { recorded: Object.keys(clean).length };
}
export async function timingReport(assessmentId: string, actor: Actor) {
  await teachingAssessment(actor, assessmentId);
  const rows = await prisma.questionTiming.findMany({
    where: { assessmentId },
    select: { questionId: true, studentUserId: true, seconds: true },
    take: 100_000,
  });
  const stats = timingAnalysis(rows);
  const qs = await prisma.question.findMany({
    where: { id: { in: stats.map((s) => s.questionId) } },
    select: { id: true, prompt: true, type: true, marks: true },
  });
  const by = new Map(qs.map((q) => [q.id, q]));
  return {
    sittings: new Set(rows.map((r) => r.studentUserId)).size,
    questions: stats.map((s) => ({
      ...s,
      prompt: (by.get(s.questionId)?.prompt ?? "").slice(0, 120),
      type: by.get(s.questionId)?.type ?? null,
      marks: by.get(s.questionId)?.marks ?? null,
    })),
  };
}
/** Which learners (ids only) stalled on one question: for a trainer following up with individuals. */
export async function slowestOnQuestion(
  assessmentId: string,
  questionId: string,
  actor: Actor,
  top = 10,
) {
  await teachingAssessment(actor, assessmentId);
  const rows = await prisma.questionTiming.findMany({
    where: { assessmentId, questionId },
    orderBy: { seconds: "desc" },
    take: Math.min(50, top),
    select: { studentUserId: true, seconds: true, visits: true },
  });
  return { questionId, slowest: rows };
}
