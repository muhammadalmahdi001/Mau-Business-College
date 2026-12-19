// A32 ENR014 — reconciliation report: portal enrolments against holds, windows, courses and failed external syncs.
import { prisma } from "./prisma.js";
import { reconcile, windowState, type ReconRow } from "./enrolment-ops-rules.js";

export async function reconciliationReport(filter: { unitId?: string } = {}) {
  const enrols = await prisma.enrollment.findMany({
    where: filter.unitId ? { unitId: filter.unitId } : {},
    select: { id: true, status: true, courseId: true, course: { select: { lmsEngine: true } } },
    take: 5000,
  });
  const ids = enrols.map((e) => e.id);
  const [fails, holds, wins] = await Promise.all([
    prisma.enrolmentSyncFailure.findMany({
      where: { enrollmentId: { in: ids }, status: "open" },
      select: { enrollmentId: true },
    }),
    prisma.enrolmentAccessHold.findMany({
      where: { enrollmentId: { in: ids }, status: "active" },
      select: { enrollmentId: true },
    }),
    prisma.enrolmentWindow.findMany({ where: { enrollmentId: { in: ids } } }),
  ]);
  const f = new Set(fails.map((x) => x.enrollmentId));
  const h = new Set(holds.map((x) => x.enrollmentId));
  const w = new Map(wins.map((x) => [x.enrollmentId, x]));
  const now = new Date();
  const rows: ReconRow[] = enrols.map((e) => ({
    enrollmentId: e.id,
    status: e.status,
    courseId: e.courseId,
    courseEngine: e.course?.lmsEngine ?? null,
    hasOpenFailure: f.has(e.id),
    hasActiveHold: h.has(e.id),
    windowEnded: windowState(w.get(e.id) ?? null, now) === "ended",
  }));
  const out = reconcile(rows);
  return { generatedAt: now.toISOString(), checked: rows.length, ...out };
}
