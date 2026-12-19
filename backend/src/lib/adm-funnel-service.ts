// B2 admissions desk — one report: the funnel, offers, seat use, appeals and who has waited longest.
import { prisma } from "./prisma.js";
import { appealStats, capacityLines, funnel, offerStats, waiting } from "./adm-funnel-rules.js";

export async function overview(now = new Date()) {
  const [apps, offers, caps, appeals, programmes] = await Promise.all([
    prisma.application.findMany({
      select: {
        id: true,
        status: true,
        programmeId: true,
        createdAt: true,
        fullName: true,
        refNumber: true,
      },
      take: 10000,
    }),
    prisma.admOffer.findMany({
      select: {
        applicationId: true,
        status: true,
        issuedAt: true,
        respondedAt: true,
        expiresAt: true,
        programmeId: true,
        intakeKey: true,
      },
      take: 10000,
    }),
    prisma.admIntakeCapacity.findMany({
      select: { programmeId: true, intakeKey: true, capacity: true },
      take: 500,
    }),
    prisma.admAppeal.findMany({
      select: { status: true, decisionStatus: true, createdAt: true, decidedAt: true },
      take: 2000,
    }),
    prisma.programme.findMany({ select: { id: true, name: true }, take: 500 }),
  ]);
  const pname = new Map(programmes.map((p) => [p.id, p.name]));
  const info = new Map(apps.map((a) => [a.id, a]));
  const lines = capacityLines(caps, offers).map((l) => ({
    ...l,
    programme: pname.get(l.programmeId) ?? l.programmeId,
  }));
  return {
    total: apps.length,
    funnel: funnel(apps),
    offers: offerStats(offers),
    capacity: lines.sort((a, b) => b.usedPct - a.usedPct),
    appeals: appealStats(appeals),
    waiting: waiting(apps, now)
      .slice(0, 25)
      .map((w) => ({
        ...w,
        name: info.get(w.id)?.fullName ?? "",
        ref: info.get(w.id)?.refNumber ?? "",
      })),
  };
}
