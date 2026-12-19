// B3 DIR-024 — set annual targets, take snapshots of live or manual figures, and show how the institution is doing against each.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import {
  isLive,
  LIVE_METRICS,
  manualProblem,
  progressOf,
  statusOf,
  targetProblem,
  trendOf,
} from "./gov-performance-rules.js";

const gate = (a: Actor, write = false) =>
  assertBusinessRecordAccess(a, "governance_registers", { write });
export const metrics = () => LIVE_METRICS;

async function liveValue(key: string, year: number): Promise<number> {
  const from = new Date(Date.UTC(year, 0, 1));
  const to = new Date(Date.UTC(year + 1, 0, 1));
  const inYear = { createdAt: { gte: from, lt: to } };
  if (key === "applications") return prisma.application.count({ where: inYear });
  if (key === "admitted")
    return prisma.application.count({
      where: { ...inYear, status: { in: ["ADMITTED", "REGISTERED"] } },
    });
  if (key === "admit_rate") {
    const decided = await prisma.application.count({
      where: { ...inYear, status: { in: ["ADMITTED", "REGISTERED", "REJECTED", "WAITLISTED"] } },
    });
    const admitted = await prisma.application.count({
      where: { ...inYear, status: { in: ["ADMITTED", "REGISTERED"] } },
    });
    return decided === 0 ? 0 : Math.round((admitted / decided) * 100);
  }
  if (key === "staff_headcount") return prisma.staffProfile.count();
  fail(400, "That live figure is not available.");
}

export async function setTarget(
  actor: Actor,
  i: {
    kpiKey: string;
    label: string;
    year: number;
    targetValue: number;
    direction: string;
    unit: string;
    amberBand: number;
    sourceKey: string;
    ownerId: string;
  },
) {
  await gate(actor, true);
  const bad = targetProblem(i);
  if (bad) fail(400, bad);
  if (
    !(await prisma.user.findFirst({
      where: { id: i.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "The owner was not found.");
  const row = await prisma.govPerformanceTarget.upsert({
    where: { kpiKey_year: { kpiKey: i.kpiKey, year: i.year } },
    update: {
      label: i.label.trim(),
      targetValue: i.targetValue,
      direction: i.direction,
      unit: i.unit,
      amberBand: i.amberBand,
      sourceKey: i.sourceKey,
      ownerId: i.ownerId,
      active: true,
    },
    create: {
      kpiKey: i.kpiKey,
      label: i.label.trim(),
      year: i.year,
      targetValue: i.targetValue,
      direction: i.direction,
      unit: i.unit,
      amberBand: i.amberBand,
      sourceKey: i.sourceKey,
      ownerId: i.ownerId,
      createdById: actor.id,
    },
  });
  await notify([i.ownerId], "You own a performance target", `${row.label} for ${row.year}.`);
  await audit(actor, "PERFORMANCE_TARGET_SET", "GovPerformanceTarget", row.id, {
    year: i.year,
    target: i.targetValue,
  });
  return { id: row.id };
}

export async function deactivate(actor: Actor, id: string) {
  await gate(actor, true);
  const t = await prisma.govPerformanceTarget.findUnique({ where: { id } });
  if (!t) fail(404, "Target not found.");
  await prisma.govPerformanceTarget.update({ where: { id }, data: { active: false } });
  await audit(actor, "PERFORMANCE_TARGET_RETIRED", "GovPerformanceTarget", id);
  return { ok: true };
}

async function snapshot(
  actor: Actor,
  t: { id: string; targetValue: number; direction: string; amberBand: number },
  actual: number,
  source: "live" | "manual",
  note?: string,
) {
  const status = statusOf(actual, t.targetValue, t.direction, t.amberBand);
  const progress = progressOf(actual, t.targetValue, t.direction);
  await prisma.govPerformanceSnapshot.create({
    data: {
      targetId: t.id,
      takenOn: new Date(),
      actual,
      status,
      progress,
      source,
      note: note?.trim() || null,
      recordedById: actor.id,
    },
  });
  return { status, progress };
}

export async function recordManual(actor: Actor, id: string, actual: number, note: string) {
  const t = await prisma.govPerformanceTarget.findUnique({ where: { id } });
  if (!t || !t.active) fail(404, "Target not found.");
  if (t.ownerId !== actor.id) await gate(actor, true);
  if (t.sourceKey !== "manual")
    fail(409, "This target takes its figure from live data. Refresh it instead.");
  const bad = manualProblem(actual, t.unit);
  if (bad) fail(400, bad);
  if (note.trim().length < 5)
    fail(400, "Say where the figure comes from, in at least 5 characters.");
  const out = await snapshot(actor, t, actual, "manual", note);
  await audit(actor, "PERFORMANCE_RECORDED", "GovPerformanceTarget", id, { actual });
  return out;
}

/** Take a snapshot of every live-sourced target for the year. */
export async function refreshLive(actor: Actor, year: number) {
  await gate(actor, true);
  const targets = await prisma.govPerformanceTarget.findMany({ where: { year, active: true } });
  let taken = 0;
  for (const t of targets) {
    if (!isLive(t.sourceKey)) continue;
    await snapshot(actor, t, await liveValue(t.sourceKey, year), "live");
    taken += 1;
  }
  await audit(actor, "PERFORMANCE_REFRESHED", "GovPerformanceTarget", String(year), { taken });
  return { taken };
}

export async function scorecard(actor: Actor, year: number) {
  await gate(actor);
  const targets = await prisma.govPerformanceTarget.findMany({
    where: { year, active: true },
    orderBy: { label: "asc" },
    include: { snapshots: { orderBy: { takenOn: "desc" }, take: 12 } },
  });
  const who = await people(targets.map((t) => t.ownerId));
  const rows = targets.map((t) => {
    const latest = t.snapshots[0];
    return {
      id: t.id,
      label: t.label,
      unit: t.unit,
      direction: t.direction,
      target: t.targetValue,
      sourceKey: t.sourceKey,
      owner: nameOf(who, t.ownerId),
      actual: latest?.actual ?? null,
      status: latest?.status ?? "none",
      progress: latest?.progress ?? 0,
      at: latest?.takenOn.toISOString() ?? null,
      trend: trendOf(
        t.snapshots.map((s) => ({ takenOn: s.takenOn, actual: s.actual })),
        t.direction,
      ),
      history: [...t.snapshots]
        .reverse()
        .map((s) => ({ at: s.takenOn.toISOString(), actual: s.actual, status: s.status })),
    };
  });
  return {
    year,
    counts: {
      green: rows.filter((r) => r.status === "green").length,
      amber: rows.filter((r) => r.status === "amber").length,
      red: rows.filter((r) => r.status === "red").length,
      none: rows.filter((r) => r.status === "none").length,
    },
    rows,
  };
}
