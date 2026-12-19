// B2 HR — workforce analytics for the HR desk. Aggregates only; personal detail stays behind the business-record gate.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import type { Actor } from "./hr-common.js";
import {
  absencePatterns,
  clashes,
  contractHorizon,
  hiringFunnel,
  latenessByPerson,
  ratingSpread,
  timeToHireDays,
} from "./hr-analytics-rules.js";

const DAY = 86_400_000;

async function nameMap(ids: string[]) {
  const staff = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, email: true },
  });
  return new Map(staff.map((s) => [s.id, s.email]));
}

export async function workforce(actor: Actor, days = 90, now = new Date()) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const from = new Date(to.getTime() - Math.min(Math.max(days, 14), 366) * DAY);
  const horizon = new Date(to.getTime() + 60 * DAY);

  const [leave, att, cands, contracts, appraisals, assignments] = await Promise.all([
    prisma.hrLeaveRequest.findMany({
      where: { endDate: { gte: from } },
      select: {
        userId: true,
        leaveType: true,
        startDate: true,
        endDate: true,
        days: true,
        status: true,
      },
      take: 10000,
    }),
    prisma.hrAttendanceEntry.findMany({
      where: { day: { gte: from, lte: to } },
      select: { userId: true, status: true, day: true },
      take: 50000,
    }),
    prisma.hrCandidate.findMany({
      select: { stage: true, vacancyId: true, createdAt: true, updatedAt: true },
      take: 10000,
    }),
    prisma.hrContract.findMany({
      select: { userId: true, endDate: true, status: true, contractType: true },
      take: 10000,
    }),
    prisma.hrAppraisal.findMany({
      where: { status: { in: ["finalised", "acknowledged"] } },
      select: { rating: true },
      take: 10000,
    }),
    prisma.hrDepartmentAssignment.findMany({
      where: { endDate: null, isPrimary: true },
      select: { userId: true, departmentId: true },
      take: 5000,
    }),
  ]);
  const dept = new Map(assignments.map((a) => [a.userId, a.departmentId]));
  const absence = absencePatterns(leave, from, to)
    .filter((a) => a.band !== "none")
    .slice(0, 20);
  const late = latenessByPerson(att)
    .filter((l) => l.latePct >= 20)
    .slice(0, 20);
  const names = await nameMap([...absence.map((a) => a.userId), ...late.map((l) => l.userId)]);
  return {
    window: { from, to, days: Math.round((to.getTime() - from.getTime()) / DAY) },
    absenceWatch: absence.map((a) => ({ ...a, who: names.get(a.userId) ?? a.userId })),
    lateWatch: late.map((l) => ({ ...l, who: names.get(l.userId) ?? l.userId })),
    leaveClashes: clashes(leave, (u) => dept.get(u) ?? null, to, horizon, 2).slice(0, 40),
    hiring: {
      funnel: hiringFunnel(cands),
      medianDaysToHire: timeToHireDays(cands),
      candidates: cands.length,
    },
    contracts: contractHorizon(contracts, now),
    ratings: ratingSpread(appraisals),
  };
}
