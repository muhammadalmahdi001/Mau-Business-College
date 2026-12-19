// A45 INT029 — false-positive review: anyone handling a case or similarity result can say the flag was wrong; a second person (not the reporter, not the decider) confirms or rejects it; a confirmed false positive on an open case is noted on the case and the share of confirmed false positives is tracked per detection method.
import { prisma } from "./prisma.js";
import { fpProblem, fpResolveProblem, falsePositiveRate } from "./a45-int-rules.js";
import {
  fail,
  audit,
  notify,
  bounded,
  mustCaseStaff,
  mustViewInt,
  type Actor,
} from "./a45-int-kit.js";

export async function report(
  actor: Actor,
  i: { caseId?: string | null; similarityCheckId?: string | null; reason: string },
) {
  const bad = fpProblem(i);
  if (bad) fail(400, bad);
  const c = i.caseId
    ? await prisma.integrityCase.findUnique({
        where: { id: i.caseId },
        select: { studentId: true, assignedToId: true, student: { select: { userId: true } } },
      })
    : null;
  if (i.caseId && !c) return fail(404, "Case not found.");
  if (
    c &&
    actor.role !== "SUPER_ADMIN" &&
    c.assignedToId !== actor.id &&
    c.student.userId !== actor.id &&
    !["REGISTRAR", "EXAMINATION_OFFICER"].includes(actor.role)
  )
    return fail(404, "Case not found.");
  if (
    i.similarityCheckId &&
    !(await prisma.similarityCheck.findUnique({
      where: { id: i.similarityCheckId },
      select: { id: true },
    }))
  )
    return fail(404, "Similarity check not found.");
  const dup = await prisma.a45IntFalsePositive.findFirst({
    where: {
      reportedById: actor.id,
      status: "pending",
      caseId: i.caseId ?? null,
      similarityCheckId: i.similarityCheckId ?? null,
    },
  });
  if (dup) return fail(409, "You already reported this; a reviewer will look at it.");
  const row = await prisma.a45IntFalsePositive.create({
    data: {
      caseId: i.caseId ?? null,
      similarityCheckId: i.similarityCheckId ?? null,
      reportedById: actor.id,
      reason: i.reason.trim(),
    },
  });
  await audit(actor.id, "int.fp.report", "A45IntFalsePositive", row.id, {});
  return row;
}
export async function queue(actor: Actor, status = "pending") {
  mustCaseStaff(actor);
  return prisma.a45IntFalsePositive.findMany({
    where: { status },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
}
export async function resolve(actor: Actor, id: string, to: string, resolution: string) {
  mustCaseStaff(actor);
  const r = await prisma.a45IntFalsePositive.findUnique({ where: { id } });
  if (!r) return fail(404, "Report not found.");
  const c = r.caseId
    ? await prisma.integrityCase.findUnique({
        where: { id: r.caseId },
        select: { decidedById: true, status: true },
      })
    : null;
  const bad = fpResolveProblem({
    reviewerId: actor.id,
    reporterId: r.reportedById,
    deciderId: c?.decidedById ?? null,
    to,
    resolution,
    status: r.status,
  });
  if (bad) fail(409, bad);
  const u = await prisma.a45IntFalsePositive.update({
    where: { id },
    data: {
      status: to,
      reviewerId: actor.id,
      resolution: resolution.trim(),
      resolvedAt: new Date(),
    },
  });
  if (to === "confirmed_false_positive") {
    if (r.caseId)
      await prisma.integrityCaseEvent.create({
        data: {
          caseId: r.caseId,
          actorId: actor.id,
          action: "false_positive_confirmed",
          note: resolution.trim().slice(0, 200),
        },
      });
    if (r.similarityCheckId)
      await prisma.similarityCheck.updateMany({
        where: { id: r.similarityCheckId, integrityCaseId: null },
        data: {
          reviewOutcome: "no_concern",
          reviewedBy: actor.id,
          reviewedAt: new Date(),
          reviewNote: `False positive: ${resolution.trim().slice(0, 200)}`,
        },
      });
  }
  await notify(
    r.reportedById,
    "False-positive report reviewed",
    `Outcome: ${to.replace(/_/g, " ")}. ${resolution.trim()}`,
  ).catch(() => undefined);
  await audit(actor.id, "int.fp.resolve", "A45IntFalsePositive", id, { to });
  return u;
}
export async function mine(actor: Actor) {
  return prisma.a45IntFalsePositive.findMany({
    where: { reportedById: actor.id },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function rates(actor: Actor, days = 365, now = new Date()) {
  mustViewInt(actor);
  const since = new Date(now.getTime() - bounded(days, 365, 1, 1095) * 86_400_000);
  const [confirmed, standing, flags, checks] = await Promise.all([
    prisma.a45IntFalsePositive.count({
      where: { status: "confirmed_false_positive", createdAt: { gte: since } },
    }),
    prisma.a45IntFalsePositive.count({
      where: { status: "flag_stands", createdAt: { gte: since } },
    }),
    prisma.integrityCase.count({ where: { createdAt: { gte: since } } }),
    prisma.similarityCheck.count({
      where: { createdAt: { gte: since }, similarityScore: { gt: 0 } },
    }),
  ]);
  return {
    confirmedFalsePositives: confirmed,
    flagsStood: standing,
    cases: flags,
    similarityResults: checks,
    falsePositivePercent: falsePositiveRate(confirmed, flags + checks),
  };
}
