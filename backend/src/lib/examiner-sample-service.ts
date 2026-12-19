// A35 EXT006 — examination sample access: a fixed, reproducible sample of graded scripts (highest, lowest, those nearest the pass mark, then an even spread). Each script is shown under a code — never a name or file — with per-question answers, marks and the marker's comment. The sample is stored, so the examiner and the college always talk about the same scripts.
import { prisma } from "./prisma.js";
import { anonCode, sampleScripts, sampleSizeFor } from "./a35-ext-rules.js";
import { requireGrant } from "./examiner-service.js";
import { fail } from "./a35-kit.js";

type Actor = { id: string; role: string };
export const codeSecret = () =>
  process.env.EXAMINER_CODE_SECRET ?? process.env.JWT_SECRET ?? "dev-examiner-code-secret";
export const percentOf = (score: number | null, total: number) =>
  score == null || total <= 0 ? 0 : Math.round((score / total) * 1000) / 10;

export async function cohortOf(assessmentId: string) {
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { totalMarks: true, passMarkPercent: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  const subs = await prisma.submission.findMany({
    where: { assessmentId, isDraft: false, score: { not: null } },
    select: { id: true, score: true, studentUserId: true, gradedById: true },
    orderBy: { id: "asc" },
    take: 5000,
  });
  return {
    total: a.totalMarks,
    pass: a.passMarkPercent ?? 50,
    subs: subs.map((s) => ({ ...s, percent: percentOf(s.score, a.totalMarks) })),
  };
}
export async function getSample(
  actor: Actor,
  assessmentId: string,
  opts: { reshuffle?: boolean } = {},
) {
  const { grant } = await requireGrant(actor, assessmentId);
  const c = await cohortOf(assessmentId);
  if (!c.subs.length) fail(409, "No marked scripts are available for this assessment yet.");
  let row = await prisma.examinerSample.findUnique({
    where: { assessmentId_examinerUserId: { assessmentId, examinerUserId: actor.id } },
  });
  let draw = 0;
  if (row && opts.reshuffle) {
    draw = Number(row.seed.split(":")[1] ?? "0") + 1;
    if (draw > 2) fail(409, "A sample can be redrawn twice at most.");
    await prisma.examinerSample.delete({ where: { id: row.id } });
    row = null;
  }
  if (!row) {
    const seed = `${assessmentId}:${draw}`;
    const pick = sampleScripts(
      c.subs.map((s) => ({ id: s.id, percent: s.percent })),
      sampleSizeFor(c.subs.length),
      c.pass,
      seed + actor.id,
    );
    row = await prisma.examinerSample.create({
      data: {
        assessmentId,
        assignmentId: grant.id,
        examinerUserId: actor.id,
        seed,
        submissionIds: pick.map((p) => p.id) as unknown as object,
        cohortSize: c.subs.length,
      },
    });
  }
  const ids = row.submissionIds as unknown as string[];
  const subs = await prisma.submission.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      studentUserId: true,
      score: true,
      feedback: true,
      questionResponses: {
        select: {
          questionId: true,
          answerGiven: true,
          marksAwarded: true,
          markerFeedback: true,
          question: { select: { prompt: true, marks: true } },
        },
      },
    },
  });
  const scripts = subs
    .map((s) => ({
      code: anonCode(codeSecret(), actor.id, s.studentUserId),
      percent: percentOf(s.score, c.total),
      score: s.score,
      overallComment: s.feedback,
      answers: s.questionResponses.map((r) => ({
        questionId: r.questionId,
        question: r.question.prompt,
        outOf: r.question.marks,
        answer: r.answerGiven,
        marks: r.marksAwarded,
        markerComment: r.markerFeedback,
      })),
    }))
    .sort((a, b) => b.percent - a.percent);
  return {
    assessmentId,
    sampleSize: scripts.length,
    cohortSize: row.cohortSize,
    drawnAt: row.createdAt,
    scripts,
  };
}
