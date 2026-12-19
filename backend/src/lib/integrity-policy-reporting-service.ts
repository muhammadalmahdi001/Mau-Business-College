// A45 INT030 — integrity policy reporting: a period report of cases (by status, source, sanction, time to decide), repeat-incident tiers, remediation completion, policy acknowledgement and false-positive rate; reports can be saved and two saved periods compared.
import { prisma } from "./prisma.js";
import { caseMetrics, compareMetrics } from "./a45-int-rules.js";
import { fail, audit, bounded, mustViewInt, type Actor } from "./a45-int-kit.js";

export async function build(actor: Actor, from: Date, to: Date) {
  mustViewInt(actor);
  if (!(from < to)) fail(400, "The start must be before the end.");
  if (to.getTime() - from.getTime() > 1100 * 86_400_000)
    fail(400, "Report at most 3 years at a time.");
  const cases = await prisma.integrityCase.findMany({
    where: { createdAt: { gte: from, lt: to } },
    select: { status: true, raisedBy: true, sanction: true, createdAt: true, decidedAt: true },
    take: 20_000,
  });
  const m = caseMetrics(cases);
  const [flags, rem, remDone, acks, students, fpConfirmed] = await Promise.all([
    prisma.a45IntRepeatFlag.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.a45IntRemediation.count({ where: { createdAt: { gte: from, lt: to } } }),
    prisma.a45IntRemediation.count({
      where: { createdAt: { gte: from, lt: to }, status: "verified" },
    }),
    prisma.a45IntAcknowledgement.findMany({
      where: { ackedAt: { lt: to } },
      distinct: ["userId"],
      select: { userId: true },
    }),
    prisma.student.count(),
    prisma.a45IntFalsePositive.count({
      where: { createdAt: { gte: from, lt: to }, status: "confirmed_false_positive" },
    }),
  ]);
  const flat = {
    cases: m.total,
    open: m.open,
    medianDaysToDecision: m.medianDaysToDecision,
    repeatFlags: flags,
    remediationAssigned: rem,
    remediationVerified: remDone,
    acknowledgedLearners: acks.length,
    learners: students,
    falsePositivesConfirmed: fpConfirmed,
    upheld: m.byStatus.upheld ?? 0,
    dismissed: m.byStatus.dismissed ?? 0,
  };
  return {
    from,
    to,
    ...m,
    repeatFlags: flags,
    remediation: {
      assigned: rem,
      verified: remDone,
      completionPercent: rem ? Number(((remDone / rem) * 100).toFixed(1)) : null,
    },
    acknowledgement: { learners: acks.length, of: students },
    falsePositivesConfirmed: fpConfirmed,
    flat,
  };
}
export async function save(actor: Actor, from: Date, to: Date) {
  const r = await build(actor, from, to);
  const row = await prisma.a45IntReportSnapshot.create({
    data: { periodFrom: from, periodTo: to, data: r as never, createdById: actor.id },
  });
  await audit(actor.id, "int.report.save", "A45IntReportSnapshot", row.id, {});
  return row;
}
export async function saved(actor: Actor, limit = 20) {
  mustViewInt(actor);
  return prisma.a45IntReportSnapshot.findMany({
    orderBy: { createdAt: "desc" },
    take: bounded(limit, 20, 1, 100),
    select: { id: true, periodFrom: true, periodTo: true, createdAt: true, createdById: true },
  });
}
export async function compare(actor: Actor, aId: string, bId: string) {
  mustViewInt(actor);
  const [a, b] = await Promise.all([
    prisma.a45IntReportSnapshot.findUnique({ where: { id: aId } }),
    prisma.a45IntReportSnapshot.findUnique({ where: { id: bId } }),
  ]);
  if (!a || !b) return fail(404, "Saved report not found.");
  return {
    before: { from: a.periodFrom, to: a.periodTo },
    after: { from: b.periodFrom, to: b.periodTo },
    changes: compareMetrics(
      (a.data as { flat: Record<string, number | null> }).flat,
      (b.data as { flat: Record<string, number | null> }).flat,
    ),
  };
}
