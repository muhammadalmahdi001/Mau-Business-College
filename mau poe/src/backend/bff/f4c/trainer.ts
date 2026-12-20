import { forbidden } from "../../core/service";
import { C } from "../../runtime/collections";
import { DAY_MS, type PortfolioDoc, type StaffDoc } from "../../runtime/domain";
import {
  clock,
  countByDay,
  docs,
  isoDay,
  lastDays,
  pct,
  round1,
  sum,
  avg,
  type Ctx,
} from "../dash-kit";
import * as L from "../learner";
import { measure } from "../coordinator";

/* ------------------------------------------------------------------------------------------------
 * Trainer dashboards: how the whole group is moving, who has gone quiet, and who needs a nudge.
 * ---------------------------------------------------------------------------------------------- */

const LIVE = new Set(["active", "submitted", "under_review", "returned", "verified"]);
export function requireTrainer(c: Ctx): void {
  if (!c.actor.roles.includes("trainer")) throw forbidden("this screen is for trainers");
}

function cohort(c: Ctx): PortfolioDoc[] {
  const mine = docs<PortfolioDoc>(
    c.app,
    C.portfolio,
    (p) => LIVE.has(p.state) && p.trainerId === c.actor.id,
  );
  if (mine.length) return mine;
  const s = c.app.store.get<StaffDoc>(C.staff, c.actor.id);
  const ids = s?.programmes ?? [];
  return docs<PortfolioDoc>(
    c.app,
    C.portfolio,
    (p) => LIVE.has(p.state) && ids.includes(p.programmeId),
  );
}

export function trainerDashboard(c: Ctx) {
  requireTrainer(c);
  const t = clock(c).getTime();
  const today = isoDay(clock(c));
  const days = lastDays(today, 28);
  const rows = cohort(c).map((p) => {
    const m = measure(c, p, t);
    const f = L.loadFacts(c, p);
    const returned = f.evidence.filter((e) => e.status === "returned").length;
    const last7 = f.evidence.filter((e) => Date.parse(e.collectedAt) >= t - 7 * DAY_MS).length;
    return { p, m, f, returned, last7, coveredPct: pct(m.covered, m.total) };
  });
  const added = countByDay(
    rows.flatMap((r) => r.f.evidence.map((e) => e.collectedAt)),
    days,
  );
  const idle = rows.filter((r) => (r.m.idleDays ?? 0) >= 14 && r.p.state === "active");
  const quiet = rows.filter(
    (r) => (r.m.idleDays ?? 0) >= 7 && (r.m.idleDays ?? 0) < 14 && r.p.state === "active",
  );
  const dist = [0, 25, 50, 75].map((lo) => ({
    label: `${lo}–${lo === 75 ? 100 : lo + 24}`,
    value: rows.filter((r) => r.coveredPct >= lo && r.coveredPct < (lo === 75 ? 101 : lo + 25))
      .length,
  }));
  const kinds = { image: 0, video: 0, audio: 0, document: 0 } as Record<string, number>;
  for (const r of rows)
    for (const e of r.f.evidence) kinds[L.KIND(e.mime)] = (kinds[L.KIND(e.mime)] ?? 0) + 1;
  return {
    updatedAt: clock(c).toISOString(),
    learners: rows.length,
    coverage: {
      meanPct: rows.length ? round1(avg(rows.map((r) => r.coveredPct)) ?? 0) : 0,
      covered: sum(rows.map((r) => r.m.covered)),
      total: sum(rows.map((r) => r.m.total)),
    },
    activity: {
      perDay: days.map((d) => ({ day: d, count: added[d] ?? 0 })),
      last7: sum(rows.map((r) => r.last7)),
      activeLearners7: rows.filter((r) => r.last7 > 0).length,
    },
    engagement: {
      active: rows.length - idle.length - quiet.length,
      quiet: quiet.length,
      idle: idle.length,
    },
    returned: {
      learners: rows.filter((r) => r.returned > 0).length,
      items: sum(rows.map((r) => r.returned)),
    },
    distribution: dist,
    evidenceKinds: Object.entries(kinds).map(([kind, count]) => ({ kind, count })),
    states: ["active", "submitted", "under_review", "returned", "verified"].map((state) => ({
      state,
      count: rows.filter((r) => r.p.state === state).length,
    })),
    needsNudge: [...idle, ...quiet]
      .sort((a, b) => (b.m.idleDays ?? 0) - (a.m.idleDays ?? 0))
      .slice(0, 6)
      .map((r) => ({
        portfolioId: r.p.id,
        name: r.m.name,
        idleDays: r.m.idleDays,
        coveredPct: r.coveredPct,
      })),
    topMovers: [...rows]
      .sort((a, b) => b.last7 - a.last7)
      .filter((r) => r.last7 > 0)
      .slice(0, 5)
      .map((r) => ({ portfolioId: r.p.id, name: r.m.name, added: r.last7 })),
  };
}

/** The whole group as a table, with the numbers a trainer sorts by in a meeting. */
export function trainerCohort(c: Ctx) {
  requireTrainer(c);
  const t = clock(c).getTime();
  const rows = cohort(c).map((p) => {
    const m = measure(c, p, t);
    const f = L.loadFacts(c, p);
    return {
      portfolioId: p.id,
      name: m.name,
      state: p.state,
      covered: m.covered,
      total: m.total,
      waiting: m.waiting,
      coveredPct: pct(m.covered, m.total),
      idleDays: m.idleDays,
      returned: f.evidence.filter((e) => e.status === "returned").length,
      evidence: f.evidence.length,
      dueAt: p.dueAt ?? null,
      daysToDue: p.dueAt ? Math.ceil((Date.parse(p.dueAt) - t) / DAY_MS) : null,
    };
  });
  rows.sort((a, b) => a.coveredPct - b.coveredPct);
  return {
    learners: rows,
    totals: {
      learners: rows.length,
      evidence: sum(rows.map((r) => r.evidence)),
      returned: sum(rows.map((r) => r.returned)),
      dueSoon: rows.filter((r) => r.daysToDue !== null && r.daysToDue >= 0 && r.daysToDue <= 14)
        .length,
    },
  };
}
