// A42 SKL018 — practice grading. Auto-graded attempts can be reviewed by the trainer, who overrides the score with feedback (a large change needs a note); the learner sees the final score, who graded it and the trainer's comment, and mastery is recomputed from the final score.
import { prisma } from "./prisma.js";
import { finalGrade, updateMastery } from "./a42-skl-rules.js";
import { loadActivity, mustManage } from "./a42-skl-core.js";
import { fail, audit, notify, type Actor } from "./a42-kit.js";
export async function override(actor: Actor, attemptId: string, score: number, feedback?: string) {
  const at0 = await prisma.practiceAttempt.findUnique({ where: { id: attemptId } });
  if (!at0) return fail(404, "Attempt not found.");
  const activity = await loadActivity(at0.activityId);
  const at = { ...at0, activity };
  await mustManage(actor, at.activity);
  const g = finalGrade(at.autoScore, at.maxScore, { score, feedback });
  if (g.problem) return fail(400, g.problem);
  const u = await prisma.practiceAttempt.update({
    where: { id: attemptId },
    data: {
      finalScore: g.score,
      gradedBy: "trainer",
      trainerFeedback: feedback?.trim().slice(0, 1000) ?? null,
      gradedById: actor.id,
      status: "graded",
    },
  });
  const pct = at.maxScore ? (g.score / at.maxScore) * 100 : 0;
  const m = await prisma.skillMastery.findUnique({
    where: { studentId_skill: { studentId: at.studentId, skill: at.activity.skill } },
  });
  const nx = updateMastery(
    { level: m?.level ?? 0, attempts: Math.max(0, (m?.attempts ?? 1) - 1) },
    pct,
    at.activity.difficulty,
  );
  await prisma.skillMastery.upsert({
    where: { studentId_skill: { studentId: at.studentId, skill: at.activity.skill } },
    create: {
      studentId: at.studentId,
      skill: at.activity.skill,
      level: nx.level,
      attempts: nx.attempts,
      lastScorePct: nx.lastScorePct,
      status: nx.status,
    },
    update: {
      level: nx.level,
      lastScorePct: nx.lastScorePct,
      status: nx.status,
      updatedAt: new Date(),
    },
  });
  const st = await prisma.student.findUnique({
    where: { id: at.studentId },
    select: { userId: true },
  });
  if (st)
    await notify(
      st.userId,
      "Practice reviewed",
      `Your trainer reviewed ${at.activity.title}: ${g.score}/${at.maxScore}.`,
    );
  await audit(actor.id, "practice.grade.override", "PracticeAttempt", attemptId, {
    from: at.autoScore,
    to: g.score,
  });
  return { attemptId: u.id, finalScore: u.finalScore, gradedBy: u.gradedBy };
}
export async function queue(actor: Actor, activityId: string) {
  const a = await loadActivity(activityId);
  await mustManage(actor, a);
  return prisma.practiceAttempt.findMany({
    where: { activityId, gradedBy: "auto", status: { in: ["graded", "awaiting_runner"] } },
    orderBy: { submittedAt: "desc" },
    take: 100,
    select: {
      id: true,
      studentId: true,
      attemptNo: true,
      autoScore: true,
      maxScore: true,
      status: true,
      submittedAt: true,
    },
  });
}
