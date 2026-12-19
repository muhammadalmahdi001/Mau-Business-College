// B3 ADS-014 — admission statistics by programme and month, with a CSV export.
import { prisma } from "./prisma.js";
import { fail } from "./adm-common.js";
import {
  monthSeries,
  offerLine,
  programmeLines,
  rangeProblem,
  toCsv,
  type StatApp,
} from "./adm-statistics-rules.js";

async function load(from?: string, to?: string, programmeId?: string) {
  const bad = rangeProblem(from, to);
  if (bad) fail(400, bad);
  const where = {
    createdAt: {
      gte: from ? new Date(from) : new Date(Date.now() - 365 * 86_400_000),
      ...(to ? { lte: new Date(`${to}T23:59:59Z`) } : {}),
    },
    ...(programmeId ? { programmeId } : {}),
  };
  const rows = await prisma.application.findMany({
    where,
    select: { id: true, programmeId: true, status: true, createdAt: true, updatedAt: true },
    take: 20000,
  });
  const decided = rows.filter((r) => r.status !== "SUBMITTED" && r.status !== "UNDER_REVIEW");
  const events = decided.length
    ? await prisma.admApplicationEvent.findMany({
        where: { applicationId: { in: decided.map((d) => d.id) }, kind: "status_changed" },
        select: { applicationId: true, createdAt: true },
        orderBy: { createdAt: "asc" },
      })
    : [];
  const first = new Map<string, Date>();
  for (const e of events) if (!first.has(e.applicationId)) first.set(e.applicationId, e.createdAt);
  const apps: StatApp[] = rows.map((r) => ({
    id: r.id,
    programmeId: r.programmeId,
    status: r.status,
    createdAt: r.createdAt,
    firstDecisionAt:
      r.status === "SUBMITTED" || r.status === "UNDER_REVIEW"
        ? null
        : (first.get(r.id) ?? r.updatedAt),
  }));
  const programmes = await prisma.programme.findMany({
    where: { id: { in: [...new Set(apps.map((a) => a.programmeId))] } },
    select: { id: true, name: true },
  });
  return { apps, names: new Map(programmes.map((p) => [p.id, p.name])) };
}

export async function admissionStatistics(i: { from?: string; to?: string; programmeId?: string }) {
  const { apps, names } = await load(i.from, i.to, i.programmeId);
  const offers = apps.length
    ? await prisma.admOffer.findMany({
        where: { applicationId: { in: apps.map((a) => a.id) } },
        select: { applicationId: true, status: true, issuedAt: true, respondedAt: true },
      })
    : [];
  const lines = programmeLines(apps, names);
  const total = apps.length;
  const admitted = apps.filter((a) => a.status === "ADMITTED" || a.status === "REGISTERED").length;
  const decided = apps.filter(
    (a) => a.status !== "SUBMITTED" && a.status !== "UNDER_REVIEW",
  ).length;
  return {
    totals: {
      applications: total,
      inReview: total - decided,
      decided,
      admitted,
      registered: apps.filter((a) => a.status === "REGISTERED").length,
      admitPct: decided === 0 ? 0 : Math.round((admitted / decided) * 100),
    },
    programmes: lines,
    months: monthSeries(apps, 12, new Date()),
    offers: offerLine(offers),
  };
}

export async function statisticsCsv(i: { from?: string; to?: string; programmeId?: string }) {
  const { apps, names } = await load(i.from, i.to, i.programmeId);
  return {
    filename: `admission-statistics-${new Date().toISOString().slice(0, 10)}.csv`,
    csv: toCsv(programmeLines(apps, names)),
  };
}
