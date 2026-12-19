// A41 WEL019 — support workload analytics: cases received, open, closed, average days to close, oldest open and open-over-7-days for each support area (counselling, accommodation, difficulty reports, barrier reports, escalations, interventions). Counts only, no learner details. Download as csv, pdf or xlsx.
import { prisma } from "./prisma.js";
import { workloadTable, type Case } from "./a41-wel-rules.js";
import { addDays, mustBeRole, type Actor } from "./a41-kit.js";
export async function table(actor: Actor, days = 90, now = new Date()) {
  mustBeRole(actor, [
    "COUNSELLOR",
    "SUPER_ADMIN",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "QA_OFFICER",
    "PROGRAMME_COORDINATOR",
    "REGISTRAR",
  ]);
  const since = addDays(now, -Math.min(Math.max(Math.trunc(days) || 90, 7), 730));
  const [couns, acc, diff, bar, esc, iv] = await Promise.all([
    prisma.counsellingRequest.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true, closedAt: true },
      take: 20000,
    }),
    prisma.accommodationRequest.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true, decidedAt: true },
      take: 20000,
    }),
    prisma.academicDifficultyReport.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true, resolvedAt: true },
      take: 20000,
    }),
    prisma.learningBarrierReport.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true, resolvedAt: true },
      take: 20000,
    }),
    prisma.supportEscalation.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true, resolvedAt: true },
      take: 20000,
    }),
    prisma.supportIntervention.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true, closedAt: true },
      take: 20000,
    }),
  ]);
  const mk = (
    team: string,
    rows: { createdAt: Date; [k: string]: unknown }[],
    closedKey: string,
  ): Case[] =>
    rows.map((r) => ({
      team,
      status: r[closedKey] ? "closed" : "open",
      createdAt: r.createdAt,
      closedAt: (r[closedKey] as Date | null) ?? null,
    }));
  return workloadTable(
    [
      ...mk("Counselling", couns, "closedAt"),
      ...mk("Accommodation", acc, "decidedAt"),
      ...mk("Academic difficulty", diff, "resolvedAt"),
      ...mk("Learning barriers", bar, "resolvedAt"),
      ...mk("Escalations", esc, "resolvedAt"),
      ...mk("Interventions", iv, "closedAt"),
    ],
    now,
  );
}
