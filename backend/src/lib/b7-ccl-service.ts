// B7 CNL-008 counselling case closure (RESTRICTED-COUNSELLING): contact attempts, a reasoned closure, and a one-in-ten review by another counsellor.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-ccl-rules.js";

const COUNSEL = ["COUNSELLOR"] as const;

export async function board(actor: Actor) {
  may(COUNSEL, actor, "Case closure is for counsellors.");
  const now = new Date();
  const open = await prisma.counsellingRequest.findMany({
    where: { status: { in: ["requested", "scheduled"] } },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  const stu = await prisma.student.findMany({
    where: { id: { in: open.map((o) => o.studentId) } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const attempts = await prisma.b7ContactAttempt.findMany({
    where: { requestId: { in: open.map((o) => o.id) } },
    orderBy: { attemptedAt: "asc" },
  });
  const plans = await prisma.b7SupportPlan.findMany({
    where: { studentId: { in: open.map((o) => o.studentId) }, status: { in: ["draft", "active"] } },
    select: { studentId: true },
  });
  const toReview = await prisma.b7CaseClosure.findMany({
    where: { sampled: true, reviewedAt: null, closedById: { not: actor.id } },
    orderBy: { closedAt: "asc" },
    take: 50,
  });
  const who = await people(toReview.map((r) => r.closedById));
  return {
    reasons: R.REASONS,
    checks: R.CHECKS,
    channels: R.CHANNELS,
    items: open.map((o) => {
      const s = stu.find((x) => x.id === o.studentId);
      const a = attempts.filter((x) => x.requestId === o.id);
      return {
        id: o.id,
        student: s ? `${s.fullName} (${s.studentNumber})` : "Student",
        status: o.status,
        openedAt: o.createdAt,
        ageDays: Math.floor((now.getTime() - o.createdAt.getTime()) / 86_400_000),
        referredTo: o.referredTo,
        attempts: a.map((x) => ({
          at: x.attemptedAt,
          channel: x.channel,
          reached: x.reachedStudent,
        })),
        noContact: R.noContactProblem(a, now) === null,
        openPlans: plans.filter((p) => p.studentId === o.studentId).length,
      };
    }),
    toReview: toReview.map((r) => ({
      id: r.id,
      closedAt: r.closedAt,
      reason: r.reason,
      closedBy: nameOf(who, r.closedById),
    })),
  };
}
export async function attempt(
  actor: Actor,
  requestId: string,
  i: { attemptedAt: Date; channel: string; reachedStudent: boolean },
) {
  may(COUNSEL, actor, "Only counsellors record contact attempts.");
  const c = await prisma.counsellingRequest.findUnique({ where: { id: requestId } });
  if (!c) fail(404, "Case not found.");
  if (!["requested", "scheduled"].includes(c.status)) fail(409, "This case is already closed.");
  if (!(R.CHANNELS as readonly string[]).includes(i.channel))
    fail(400, "Choose how you tried to reach the student.");
  if (i.attemptedAt.getTime() > Date.now() + 3_600_000)
    fail(400, "An attempt cannot be in the future.");
  if (i.attemptedAt.getTime() < c.createdAt.getTime())
    fail(400, "An attempt cannot be before the case was opened.");
  const a = await prisma.b7ContactAttempt.create({
    data: {
      requestId,
      attemptedAt: i.attemptedAt,
      channel: i.channel,
      reachedStudent: i.reachedStudent,
      recordedById: actor.id,
    },
  });
  await audit(actor, "CCL_ATTEMPT", "CounsellingRequest", requestId);
  return { id: a.id };
}
export async function close(
  actor: Actor,
  requestId: string,
  i: { reason: string; checklist: Record<string, boolean>; followUpOn: Date | null },
) {
  may(COUNSEL, actor, "Only counsellors close cases.");
  const c = await prisma.counsellingRequest.findUnique({ where: { id: requestId } });
  if (!c) fail(404, "Case not found.");
  if (!["requested", "scheduled"].includes(c.status)) fail(409, "This case is already closed.");
  const attempts = await prisma.b7ContactAttempt.findMany({ where: { requestId } });
  const openPlans = await prisma.b7SupportPlan.count({
    where: { studentId: c.studentId, status: { in: ["draft", "active"] } },
  });
  const bad = R.closeProblem({
    ...i,
    referredTo: c.referredTo,
    now: new Date(),
    attempts,
    openPlans,
  });
  if (bad) fail(400, bad);
  const sample = R.sampled(requestId);
  const now = new Date();
  await prisma.$transaction([
    prisma.b7CaseClosure.create({
      data: {
        requestId,
        closedById: actor.id,
        reason: i.reason,
        checklist: i.checklist,
        followUpOn: i.checklist.followUpOffered ? i.followUpOn : null,
        sampled: sample,
      },
    }),
    prisma.counsellingRequest.update({
      where: { id: requestId },
      data: { status: R.statusFor(i.reason), closedAt: now, handledById: actor.id },
    }),
  ]);
  if (sample) {
    const peers = await prisma.user.findMany({
      where: { role: "COUNSELLOR", isActive: true, id: { not: actor.id } },
      select: { id: true },
    });
    await notify(
      peers.map((p) => p.id),
      "Student support",
      "A closed case is waiting for a quality check.",
    );
  }
  await audit(actor, "CCL_CLOSE", "CounsellingRequest", requestId, { reason: i.reason });
  return { closed: true, sampled: sample };
}
export async function reviewClosure(
  actor: Actor,
  closureId: string,
  i: { outcome: string; note: string },
) {
  may(COUNSEL, actor, "Only counsellors review closures.");
  const c = await prisma.b7CaseClosure.findUnique({ where: { id: closureId } });
  if (!c) fail(404, "Closure not found.");
  if (!c.sampled) fail(409, "This closure was not selected for review.");
  if (c.reviewedAt) fail(409, "Already reviewed.");
  if (c.closedById === actor.id) fail(403, "You cannot review your own closure.");
  const bad = R.reviewProblem(i.outcome, i.note);
  if (bad) fail(400, bad);
  await prisma.b7CaseClosure.update({
    where: { id: closureId },
    data: { reviewedById: actor.id, reviewedAt: new Date(), reviewOutcome: i.outcome },
  });
  if (i.outcome === "query")
    await notify(
      [c.closedById],
      "Student support",
      "A closed case has a question from the quality check. Please open your closure queue.",
    );
  await audit(actor, "CCL_REVIEW", "B7CaseClosure", closureId, { outcome: i.outcome });
  return { outcome: i.outcome };
}
export async function followUps(actor: Actor) {
  may(COUNSEL, actor, "Follow-ups are for counsellors.");
  const rows = await prisma.b7CaseClosure.findMany({
    where: { followUpOn: { not: null }, closedById: actor.id },
    orderBy: { followUpOn: "asc" },
    take: 100,
  });
  const now = Date.now();
  return {
    items: rows.map((r) => ({
      id: r.id,
      requestId: r.requestId,
      followUpOn: r.followUpOn,
      overdue: (r.followUpOn?.getTime() ?? 0) < now,
    })),
  };
}
