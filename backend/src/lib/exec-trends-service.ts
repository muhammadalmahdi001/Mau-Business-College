// B3 DIR-002 — intake trends over 24 months, year-on-year, and the annual intake targets the Principal sets.
import { prisma } from "./prisma.js";
import { assertExec, audit, fail, type Actor } from "./exec-common.js";
import {
  isMetric,
  METRICS,
  monthlySeries,
  targetLine,
  targetProblem,
  yearOnYear,
} from "./exec-trends-rules.js";

async function datesFor(metric: string, since: Date): Promise<Date[]> {
  if (metric === "applications")
    return (
      await prisma.application.findMany({
        where: { createdAt: { gte: since } },
        select: { createdAt: true },
        take: 100000,
      })
    ).map((r) => r.createdAt);
  if (metric === "offers")
    return (
      await prisma.admOffer.findMany({
        where: { issuedAt: { gte: since } },
        select: { issuedAt: true },
        take: 100000,
      })
    ).map((r) => r.issuedAt);
  if (metric === "acceptances")
    return (
      await prisma.admOffer.findMany({
        where: { status: "accepted", respondedAt: { gte: since } },
        select: { respondedAt: true },
        take: 100000,
      })
    ).map((r) => r.respondedAt as Date);
  return (
    await prisma.student.findMany({
      where: { createdAt: { gte: since } },
      select: { createdAt: true },
      take: 100000,
    })
  ).map((r) => r.createdAt);
}

export const metrics = () => METRICS;

export async function trends(actor: Actor, programmeId?: string) {
  assertExec(actor);
  const now = new Date();
  const since = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 23, 1));
  const out = [];
  for (const m of METRICS) {
    const series = monthlySeries(await datesFor(m.id, since), 24, now);
    out.push({ metric: m.id, label: m.label, series: series.slice(-12), yoy: yearOnYear(series) });
  }
  return {
    generatedAt: now.toISOString(),
    programmeScoped: false,
    metrics: out,
    note: programmeId
      ? "Programme filter applies to targets only. Monthly series are institution-wide."
      : "",
  };
}

export async function targets(actor: Actor, year: number) {
  assertExec(actor);
  const now = new Date();
  const rows = await prisma.govIntakeTarget.findMany({
    where: { year, programmeKey: "ALL" },
    orderBy: { metric: "asc" },
  });
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const lines = [];
  for (const m of METRICS) {
    const t = rows.find((r) => r.metric === m.id);
    const actual = (await datesFor(m.id, yearStart)).filter(
      (d) => d.getUTCFullYear() === year,
    ).length;
    lines.push({
      metric: m.id,
      label: m.label,
      target: t?.target ?? null,
      note: t?.note ?? null,
      actual,
      line: t ? targetLine(m.id, t.target, actual, now) : null,
    });
  }
  return { year, lines };
}

export async function setTarget(
  actor: Actor,
  i: { metric: string; year: number; target: number; note?: string },
) {
  assertExec(actor);
  const bad = targetProblem(i);
  if (bad) fail(400, bad);
  if (!isMetric(i.metric)) fail(400, "Choose what the target counts.");
  const row = await prisma.govIntakeTarget.upsert({
    where: { programmeKey_year_metric: { programmeKey: "ALL", year: i.year, metric: i.metric } },
    update: { target: i.target, note: i.note?.trim() || null, setById: actor.id },
    create: {
      programmeKey: "ALL",
      year: i.year,
      metric: i.metric,
      target: i.target,
      note: i.note?.trim() || null,
      setById: actor.id,
    },
  });
  await audit(actor, "INTAKE_TARGET_SET", "GovIntakeTarget", row.id, {
    metric: i.metric,
    year: i.year,
    target: i.target,
  });
  return { id: row.id };
}
