// A41 WEL013 — intervention outcome reviews. After a support intervention, the reviewer records the result (improved, no change, worsened, resolved) with evidence. Not-working results require a follow-up date and notify the course team; "resolved" closes the intervention. The learner's engagement in the 14 days before and after the intervention is attached as evidence.
import { prisma } from "./prisma.js";
import { reviewProblem, REVIEW_RESULTS } from "./a41-wel-rules.js";
import { addDays, audit, fail, notify, scopeOf, type Actor } from "./a41-kit.js";
export const results = () => REVIEW_RESULTS;
async function engagement(studentUserId: string, courseId: string, at: Date) {
  const st = await prisma.student.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  const mk = (from: Date, to: Date) =>
    prisma.lessonView.count({
      where: { userId: studentUserId, courseId, viewedAt: { gte: from, lt: to } },
    });
  const [before, after] = await Promise.all([mk(addDays(at, -14), at), mk(at, addDays(at, 14))]);
  const att = st
    ? await prisma.attendanceRecord.findMany({
        where: {
          studentId: st.id,
          courseId,
          sessionDate: { gte: addDays(at, -28), lt: addDays(at, 28) },
        },
        select: { sessionDate: true, present: true },
        take: 100,
      })
    : [];
  const rate = (l: typeof att) =>
    l.length ? Math.round((l.filter((a) => a.present).length / l.length) * 100) : null;
  return {
    lessonViewsBefore: before,
    lessonViewsAfter: after,
    attendanceBeforePct: rate(att.filter((a) => a.sessionDate < at)),
    attendanceAfterPct: rate(att.filter((a) => a.sessionDate >= at)),
  };
}
export async function review(
  actor: Actor,
  interventionId: string,
  o: { result: string; evidence: string; followUpAt?: string },
  now = new Date(),
) {
  const scope = await scopeOf(actor);
  if (!scope.staff) return fail(403, "Not allowed.");
  const iv = await prisma.supportIntervention.findUnique({ where: { id: interventionId } });
  if (!iv) return fail(404, "Intervention not found.");
  if (!scope.all && !scope.courseIds.includes(iv.courseId))
    return fail(403, "This intervention is not for your courses.");
  const followUp = o.followUpAt ? new Date(o.followUpAt) : null,
    bad = reviewProblem({ ...o, followUpAt: followUp, now });
  if (bad) return fail(400, bad);
  const eng = await engagement(iv.studentUserId, iv.courseId, iv.createdAt);
  const row = await prisma.interventionOutcomeReview.create({
    data: {
      interventionId,
      reviewerId: actor.id,
      result: o.result,
      evidence: `${o.evidence.trim()}\n[engagement] ${JSON.stringify(eng)}`,
      followUpAt: followUp,
    },
  });
  if (o.result === "resolved")
    await prisma.supportIntervention.update({
      where: { id: iv.id },
      data: { status: "CLOSED", outcome: "resolved", closedAt: now },
    });
  else if (o.result !== "improved")
    await prisma.supportIntervention.update({
      where: { id: iv.id },
      data: { status: "IN_PROGRESS", outcome: o.result },
    });
  if (o.result === "no_change" || o.result === "worsened") {
    const c = await prisma.course.findUnique({
      where: { id: iv.courseId },
      select: { trainer: { select: { userId: true } } },
    });
    if (c?.trainer?.userId && c.trainer.userId !== actor.id)
      await notify(
        c.trainer.userId,
        "An intervention has not worked",
        `Review result: ${o.result.replace("_", " ")}. Follow-up ${followUp?.toISOString().slice(0, 10)}.`,
      );
  }
  await audit(actor.id, "INTERVENTION_OUTCOME_REVIEWED", "SupportIntervention", iv.id, {
    result: o.result,
  });
  return { ...row, engagement: eng };
}
export async function history(actor: Actor, interventionId: string) {
  const scope = await scopeOf(actor);
  if (!scope.staff) return fail(403, "Not allowed.");
  const iv = await prisma.supportIntervention.findUnique({ where: { id: interventionId } });
  if (!iv) return fail(404, "Intervention not found.");
  if (!scope.all && !scope.courseIds.includes(iv.courseId))
    return fail(403, "This intervention is not for your courses.");
  return {
    intervention: iv,
    reviews: await prisma.interventionOutcomeReview.findMany({
      where: { interventionId },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  };
}
export async function dueFollowUps(actor: Actor, now = new Date()) {
  const scope = await scopeOf(actor);
  if (!scope.staff) return fail(403, "Not allowed.");
  const rows = await prisma.interventionOutcomeReview.findMany({
    where: { followUpAt: { lte: addDays(now, 7) } },
    orderBy: { followUpAt: "asc" },
    take: 200,
  });
  const ivs = await prisma.supportIntervention.findMany({
    where: {
      id: { in: rows.map((r) => r.interventionId) },
      status: { not: "CLOSED" },
      ...(scope.all ? {} : { courseId: { in: scope.courseIds } }),
    },
  });
  const open = new Set(ivs.map((i) => i.id));
  return rows
    .filter((r) => open.has(r.interventionId))
    .map((r) => ({
      interventionId: r.interventionId,
      followUpAt: r.followUpAt,
      overdue: !!r.followUpAt && r.followUpAt < now,
    }));
}
