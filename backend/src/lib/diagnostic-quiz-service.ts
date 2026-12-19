// A34 QUIZ010 — diagnostic quizzes: no pass/fail; each attempt yields the learner's weak and strong learning outcomes.
import { prisma } from "./prisma.js";
import { diagnosticByOutcome, validateWeakThreshold } from "./a34-quiz-rules.js";
import { audit, fail, teachingAssessment } from "./a34-kit.js";

type Actor = { id: string; role: string };
export async function markDiagnostic(assessmentId: string, weakThreshold: number, actor: Actor) {
  const bad = validateWeakThreshold(weakThreshold);
  if (bad) fail(400, bad);
  const a = await teachingAssessment(actor, assessmentId);
  if (a.builderType !== "QUIZ" && a.type !== "FORMATIVE_QUIZ")
    fail(409, "Only quizzes can be diagnostic.");
  const row = await prisma.diagnosticAssessment.upsert({
    where: { assessmentId },
    create: { assessmentId, weakThreshold, createdById: actor.id },
    update: { weakThreshold },
  });
  await audit(actor.id, "QUIZ_DIAGNOSTIC_SET", "Assessment", assessmentId, { weakThreshold });
  return row;
}
export async function unmarkDiagnostic(assessmentId: string, actor: Actor) {
  await teachingAssessment(actor, assessmentId);
  if (await prisma.quizDiagnosticResult.count({ where: { assessmentId } }))
    fail(
      409,
      "Learners already have diagnostic results; the quiz can no longer be switched to graded.",
    );
  await prisma.diagnosticAssessment.deleteMany({ where: { assessmentId } });
  await audit(actor.id, "QUIZ_DIAGNOSTIC_CLEARED", "Assessment", assessmentId);
  return { diagnostic: false };
}
export const diagnosticConfig = (assessmentId: string) =>
  prisma.diagnosticAssessment.findUnique({ where: { assessmentId } });
/** Called from the submit path for every attempt on a diagnostic quiz: stores and returns the per-outcome picture. */
export async function recordDiagnosticAttempt(input: {
  assessmentId: string;
  studentUserId: string;
  submissionId: string;
  rows: { questionId: string; maxMarks: number; marksAwarded: number | null }[];
}) {
  const cfg = await diagnosticConfig(input.assessmentId);
  if (!cfg) return null;
  const qs = await prisma.question.findMany({
    where: { id: { in: input.rows.map((r) => r.questionId) } },
    select: {
      id: true,
      learningOutcomeId: true,
      topic: true,
      learningOutcome: { select: { code: true, description: true } },
    },
  });
  const by = new Map(qs.map((q) => [q.id, q]));
  const rows = input.rows.map((r) => {
    const q = by.get(r.questionId);
    return {
      ...r,
      key: q?.learningOutcomeId
        ? (q.learningOutcome?.code ?? q.learningOutcomeId)
        : q?.topic
          ? `topic:${q.topic}`
          : null,
      label: q?.learningOutcome?.description ?? q?.topic ?? null,
    };
  });
  const d = diagnosticByOutcome(rows, cfg.weakThreshold);
  const saved = await prisma.quizDiagnosticResult.upsert({
    where: { submissionId: input.submissionId },
    create: {
      assessmentId: input.assessmentId,
      studentUserId: input.studentUserId,
      submissionId: input.submissionId,
      byOutcome: d.outcomes as unknown as object,
      weakOutcomes: d.weak as unknown as object,
    },
    update: {
      byOutcome: d.outcomes as unknown as object,
      weakOutcomes: d.weak as unknown as object,
    },
  });
  return { id: saved.id, ...d, weakThreshold: cfg.weakThreshold };
}
export async function myDiagnosticResults(userId: string, assessmentId: string) {
  return prisma.quizDiagnosticResult.findMany({
    where: { assessmentId, studentUserId: userId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
}
/** Cohort view for staff: which outcomes most learners are weak in (no individual names beyond ids). */
export async function cohortDiagnostic(assessmentId: string, actor: Actor) {
  await teachingAssessment(actor, assessmentId);
  const latest = new Map<
    string,
    {
      studentUserId: string;
      weak: string[];
      outcomes: { key: string; label: string; percent: number }[];
    }
  >();
  for (const r of await prisma.quizDiagnosticResult.findMany({
    where: { assessmentId },
    orderBy: { createdAt: "asc" },
    take: 5000,
  }))
    latest.set(r.studentUserId, {
      studentUserId: r.studentUserId,
      weak: r.weakOutcomes as string[],
      outcomes: r.byOutcome as never,
    });
  const counts = new Map<
    string,
    { key: string; label: string; weakLearners: number; sum: number; n: number }
  >();
  for (const l of latest.values())
    for (const o of l.outcomes) {
      const c = counts.get(o.key) ?? { key: o.key, label: o.label, weakLearners: 0, sum: 0, n: 0 };
      c.n++;
      c.sum += o.percent;
      if (l.weak.includes(o.key)) c.weakLearners++;
      counts.set(o.key, c);
    }
  return {
    learners: latest.size,
    outcomes: [...counts.values()]
      .map((c) => ({
        key: c.key,
        label: c.label,
        weakLearners: c.weakLearners,
        averagePercent: Math.round((c.sum / c.n) * 10) / 10,
      }))
      .sort((a, b) => b.weakLearners - a.weakLearners),
  };
}
