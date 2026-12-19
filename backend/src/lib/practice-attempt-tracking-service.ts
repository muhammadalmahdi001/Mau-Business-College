// A42 SKL016 — practice attempt tracking. A learner's attempts per activity (score, time taken, trend), attempts left, best and latest score; staff can see every learner's attempts on an activity they manage.
import { prisma } from "./prisma.js";
import { attemptState } from "./a42-skl-rules.js";
import { loadActivity, mustManage, activitiesById } from "./a42-skl-core.js";
import { mustBeStudent, type Actor } from "./a42-kit.js";
export async function mine(actor: Actor, activityId: string) {
  const st = await mustBeStudent(actor);
  const a = await loadActivity(activityId);
  const rows = await prisma.practiceAttempt.findMany({
    where: { activityId, studentId: st.id },
    orderBy: { attemptNo: "asc" },
    select: {
      id: true,
      attemptNo: true,
      finalScore: true,
      maxScore: true,
      status: true,
      durationSec: true,
      submittedAt: true,
      trainerFeedback: true,
    },
  });
  return { activity: a.title, ...attemptState(a, rows), attempts: rows };
}
export async function history(actor: Actor, limit = 50) {
  const st = await mustBeStudent(actor);
  const rows = await prisma.practiceAttempt.findMany({
    where: { studentId: st.id },
    orderBy: { submittedAt: "desc" },
    take: Math.min(limit, 200),
  });
  const acts = await activitiesById(rows.map((r) => r.activityId));
  return rows.map((r) => ({
    id: r.id,
    activity: acts.get(r.activityId)?.title ?? "",
    skill: acts.get(r.activityId)?.skill ?? "",
    kind: acts.get(r.activityId)?.kind ?? "",
    attemptNo: r.attemptNo,
    pct: r.maxScore ? Math.round((r.finalScore / r.maxScore) * 100) : 0,
    submittedAt: r.submittedAt,
  }));
}
export async function forActivity(actor: Actor, activityId: string) {
  const a = await loadActivity(activityId);
  await mustManage(actor, a);
  const rows = await prisma.practiceAttempt.findMany({
    where: { activityId },
    orderBy: { submittedAt: "desc" },
    take: 500,
  });
  const studs = await prisma.student.findMany({
    where: { id: { in: rows.map((r) => r.studentId) } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  return rows.map((r) => ({
    attemptId: r.id,
    learner: studs.find((s) => s.id === r.studentId)?.fullName ?? "",
    studentNumber: studs.find((s) => s.id === r.studentId)?.studentNumber ?? "",
    attemptNo: r.attemptNo,
    score: r.finalScore,
    max: r.maxScore,
    status: r.status,
    gradedBy: r.gradedBy,
    submittedAt: r.submittedAt,
  }));
}
