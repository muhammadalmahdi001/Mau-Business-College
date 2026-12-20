import { forbidden } from "../../core/service";
import { C } from "../../runtime/collections";
import {
  DAY_MS,
  type DecisionDoc,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "../../runtime/domain";
import { F4B, type AppealDoc, type PlacementDoc } from "../f4b/store";
import { measure, INACTIVE_DAYS, BEHIND_PCT } from "../coordinator";
import {
  avg,
  clock,
  countByWeek,
  delta,
  docs,
  groupBy,
  isoDay,
  lastWeeks,
  median,
  pct,
  percentile,
  round1,
  sum,
  weekStart,
  type Ctx,
} from "../dash-kit";
import * as L from "../learner";

/* ------------------------------------------------------------------------------------------------
 * Programme coordination: the whole programme in one view, who has capacity, whether reviews are
 * on time, and exports for meetings. Exports are audited because they carry learner names.
 * ---------------------------------------------------------------------------------------------- */

const COORD = ["programme_coordinator", "centre_manager", "institution_admin"];
export function requireCoordinator(c: Ctx): void {
  if (!c.actor.roles.some((r) => COORD.includes(r)))
    throw forbidden("this screen is for programme coordinators");
}

const LIVE = new Set(["active", "submitted", "under_review", "returned", "verified"]);
const portfolios = (c: Ctx) => docs<PortfolioDoc>(c.app, C.portfolio, (p) => LIVE.has(p.state));

export function coordinatorDashboard(c: Ctx) {
  requireCoordinator(c);
  const t = clock(c).getTime();
  const today = isoDay(clock(c));
  const ps = portfolios(c);
  const rows = ps.map((p) => measure(c, p, t));
  const weeks = lastWeeks(today, 8);
  const reviews = docs<ReviewDoc>(c.app, C.review);
  const decisions = docs<DecisionDoc>(c.app, C.decision);
  const submitted = ps.flatMap((p) =>
    p.stateHistory.filter((h) => h.to === "submitted").map((h) => h.at),
  );
  const verified = ps.flatMap((p) =>
    p.stateHistory.filter((h) => h.to === "verified").map((h) => h.at),
  );
  const submittedByWeek = countByWeek(submitted, weeks);
  const decidedByWeek = countByWeek(
    decisions.map((d) => d.decidedAt),
    weeks,
  );
  const verifiedByWeek = countByWeek(verified, weeks);
  const thisWeek = weeks[weeks.length - 1];
  const lastWeek = weeks[weeks.length - 2];
  const open = reviews.filter((r) => r.status === "open");
  const overdue = open.filter((r) => Date.parse(r.dueAt) < t);
  const appeals = docs<AppealDoc>(c.app, F4B.appeal);
  const placements = docs<PlacementDoc>(c.app, F4B.placement);
  const staff = docs<StaffDoc>(
    c.app,
    C.staff,
    (s) => s.roles.some((r) => ["internal_assessor", "rpl_assessor"].includes(r)) && s.active,
  );
  const capacity = sum(staff.map((s) => s.capacity));
  const behind = rows.filter(
    (r) =>
      r.p.state === "active" &&
      r.p.dueAt &&
      Date.parse(r.p.dueAt) - t < 21 * DAY_MS &&
      pct(r.covered, r.total) < BEHIND_PCT,
  );
  const idle = rows.filter((r) => r.p.state === "active" && (r.idleDays ?? 0) >= INACTIVE_DAYS);
  const byState: Record<string, PortfolioDoc[]> = groupBy(ps, (p) => p.state);
  const total = sum(rows.map((r) => r.total));
  const covered = sum(rows.map((r) => r.covered));
  return {
    updatedAt: clock(c).toISOString(),
    learners: ps.length,
    coverage: { pct: pct(covered, total), covered, total },
    states: ["active", "submitted", "under_review", "returned", "verified"].map((s) => ({
      state: s,
      count: (byState[s] ?? []).length,
    })),
    flow: weeks.map((w) => ({
      weekStart: w,
      submitted: submittedByWeek[w] ?? 0,
      decided: decidedByWeek[w] ?? 0,
      verified: verifiedByWeek[w] ?? 0,
    })),
    throughput: {
      submitted: delta(submittedByWeek[thisWeek] ?? 0, submittedByWeek[lastWeek] ?? 0),
      decided: delta(decidedByWeek[thisWeek] ?? 0, decidedByWeek[lastWeek] ?? 0),
    },
    reviews: {
      open: open.length,
      overdue: overdue.length,
      capacity,
      usedPct: capacity ? pct(open.length, capacity) : null,
    },
    risk: { behind: behind.length, idle: idle.length, returned: (byState.returned ?? []).length },
    atRisk: [...behind, ...idle.filter((r) => !behind.includes(r))].slice(0, 8).map((r) => ({
      portfolioId: r.p.id,
      name: r.name,
      coveredPct: pct(r.covered, r.total),
      idleDays: r.idleDays,
      reason: behind.includes(r) ? "behind" : "idle",
    })),
    units: unitCoverage(c, rows),
    appeals: {
      open: appeals.filter((a) => ["filed", "acknowledged", "under_review"].includes(a.status))
        .length,
      upheld: appeals.filter((a) => a.status === "upheld").length,
      total: appeals.length,
    },
    placements: {
      total: placements.length,
      hoursSigned: sum(placements.map((p) => L2.signedHours(c, p.learnerId))),
    },
  };
}

/** Small local wrapper so placement hours come from the same logbook documents the learner and supervisor see. */
const L2 = {
  signedHours: (c: Ctx, learnerId: string): number =>
    sum(
      docs<{ learnerId: string; hours: number; signedOn?: string }>(
        c.app,
        F4B.log,
        (l) => l.learnerId === learnerId && !!l.signedOn,
      ).map((l) => l.hours),
    ),
};

function unitCoverage(c: Ctx, rows: ReturnType<typeof measure>[]) {
  const agg = new Map<string, { total: number; covered: number }>();
  for (const r of rows)
    for (const [id, u] of r.units) {
      const a = agg.get(id) ?? { total: 0, covered: 0 };
      a.total += u.total;
      a.covered += u.covered;
      agg.set(id, a);
    }
  return [...agg.entries()]
    .map(([id, a]) => {
      const u = c.app.store.get<{ code: string; title: string }>("curriculum.units", id);
      return {
        id,
        code: u?.code ?? id,
        title: u?.title ?? id,
        coveredPct: pct(a.covered, a.total),
      };
    })
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/** Each assessor's load against capacity, how old their open reviews are, and how long the queue would take to clear at their recent pace. */
export function capacityPlan(c: Ctx) {
  requireCoordinator(c);
  const t = clock(c).getTime();
  const reviews = docs<ReviewDoc>(c.app, C.review);
  const staff = docs<StaffDoc>(c.app, C.staff, (s) =>
    s.roles.some((r) => ["internal_assessor", "rpl_assessor"].includes(r)),
  );
  const rows = staff.map((s) => {
    const mine = reviews.filter((r) => r.assessorId === s.id);
    const open = mine.filter((r) => r.status === "open");
    const doneRecent = mine.filter(
      (r) =>
        r.status === "complete" && r.completedAt && Date.parse(r.completedAt) >= t - 28 * DAY_MS,
    );
    const perWeek = doneRecent.length / 4;
    const onLeave = (s.onLeave ?? []).some((l) => Date.parse(l.from) <= t && Date.parse(l.to) >= t);
    return {
      assessorId: s.id,
      name: s.name,
      active: s.active && !onLeave,
      onLeave,
      capacity: s.capacity,
      open: open.length,
      usedPct: s.capacity ? pct(open.length, s.capacity) : null,
      overdue: open.filter((r) => Date.parse(r.dueAt) < t).length,
      oldestDays: open.length
        ? Math.max(...open.map((r) => Math.floor((t - Date.parse(r.assignedAt)) / DAY_MS)))
        : 0,
      finished28: doneRecent.length,
      weeksToClear: perWeek > 0 ? round1(open.length / perWeek) : null,
      room: Math.max(0, s.capacity - open.length),
    };
  });
  rows.sort((a, b) => (b.usedPct ?? 0) - (a.usedPct ?? 0));
  const room = sum(rows.filter((r) => r.active).map((r) => r.room));
  return {
    assessors: rows,
    totals: {
      capacity: sum(rows.map((r) => r.capacity)),
      open: sum(rows.map((r) => r.open)),
      room,
      overloaded: rows.filter((r) => (r.usedPct ?? 0) > 100).length,
      onLeave: rows.filter((r) => r.onLeave).length,
    },
  };
}

const BUCKETS: Array<{ id: string; max: number }> = [
  { id: "d1", max: 1 },
  { id: "d2", max: 2 },
  { id: "d3_5", max: 5 },
  { id: "d6_10", max: 10 },
  { id: "d11p", max: Infinity },
];

/** Review turnaround across the programme: how long reviews take and how many finished on time. */
export function slaReport(c: Ctx) {
  requireCoordinator(c);
  const t = clock(c).getTime();
  const reviews = docs<ReviewDoc>(c.app, C.review);
  const done = reviews.filter((r) => r.status === "complete" && r.completedAt);
  const days = done.map((r) => (Date.parse(r.completedAt!) - Date.parse(r.assignedAt)) / DAY_MS);
  const onTime = done.filter((r) => Date.parse(r.completedAt!) <= Date.parse(r.dueAt));
  const weeks = lastWeeks(isoDay(clock(c)), 8);
  const weekly = weeks.map((w) => {
    const inWeek = done.filter((r) => weekStart(r.completedAt!) === w);
    const fine = inWeek.filter((r) => Date.parse(r.completedAt!) <= Date.parse(r.dueAt)).length;
    return {
      weekStart: w,
      finished: inWeek.length,
      onTimePct: inWeek.length ? pct(fine, inWeek.length) : null,
    };
  });
  const buckets = BUCKETS.map((b, i) => ({
    id: b.id,
    count: days.filter((d) => d <= b.max && d > (i ? BUCKETS[i - 1].max : -1)).length,
  }));
  const open = reviews.filter((r) => r.status === "open");
  const escalated = open.filter((r) => r.escalationLevel > 0);
  const staff = new Map(docs<StaffDoc>(c.app, C.staff).map((s) => [s.id, s.name]));
  const byAssessor = Object.entries(groupBy(done, (r) => r.assessorId))
    .map(([id, list]) => ({
      assessorId: id,
      name: staff.get(id) ?? id,
      finished: list.length,
      medianDays: round1(
        median(list.map((r) => (Date.parse(r.completedAt!) - Date.parse(r.assignedAt)) / DAY_MS)) ??
          0,
      ),
      onTimePct: pct(
        list.filter((r) => Date.parse(r.completedAt!) <= Date.parse(r.dueAt)).length,
        list.length,
      ),
    }))
    .sort((a, b) => a.onTimePct - b.onTimePct);
  return {
    finished: done.length,
    onTimePct: done.length ? pct(onTime.length, done.length) : null,
    medianDays: median(days) === null ? null : round1(median(days)!),
    p90Days: percentile(days, 90) === null ? null : round1(percentile(days, 90)!),
    meanDays: avg(days) === null ? null : round1(avg(days)!),
    weekly,
    buckets,
    open: {
      total: open.length,
      overdue: open.filter((r) => Date.parse(r.dueAt) < t).length,
      escalated: escalated.length,
      maxLevel: escalated.length ? Math.max(...escalated.map((r) => r.escalationLevel)) : 0,
    },
    byAssessor,
  };
}

/* ---------------------------------------------------------------- exports */

const csvCell = (v: unknown): string => {
  const s = v === null || v === undefined ? "" : String(v);
  // A cell that starts with a formula character is prefixed so a spreadsheet opens it as text.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export const toCsv = (header: string[], rows: unknown[][]): string =>
  [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

export const EXPORT_KINDS = ["learners", "reviews", "appeals"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

/** Builds a CSV for a meeting. Every export is written to the audit trail with who asked and how many rows left. */
export function exportReport(c: Ctx, kind: string) {
  requireCoordinator(c);
  if (!(EXPORT_KINDS as readonly string[]).includes(kind))
    throw forbidden("that report does not exist");
  const t = clock(c).getTime();
  const day = isoDay(clock(c));
  let header: string[] = [];
  let rows: unknown[][] = [];
  if (kind === "learners") {
    header = [
      "Learner",
      "Portfolio state",
      "Criteria",
      "Covered",
      "Waiting",
      "Coverage %",
      "Days since last activity",
      "Target date",
    ];
    rows = portfolios(c).map((p) => {
      const m = measure(c, p, t);
      return [
        m.name,
        p.state,
        m.total,
        m.covered,
        m.waiting,
        pct(m.covered, m.total),
        m.idleDays ?? "",
        p.dueAt?.slice(0, 10) ?? "",
      ];
    });
  } else if (kind === "reviews") {
    const names = new Map(docs<StaffDoc>(c.app, C.staff).map((s) => [s.id, s.name]));
    header = [
      "Review",
      "Assessor",
      "Status",
      "Assigned",
      "Due",
      "Completed",
      "Days taken",
      "Escalation level",
    ];
    rows = docs<ReviewDoc>(c.app, C.review).map((r) => [
      r.id,
      names.get(r.assessorId) ?? r.assessorId,
      r.status,
      r.assignedAt.slice(0, 10),
      r.dueAt.slice(0, 10),
      r.completedAt?.slice(0, 10) ?? "",
      r.completedAt ? round1((Date.parse(r.completedAt) - Date.parse(r.assignedAt)) / DAY_MS) : "",
      r.escalationLevel,
    ]);
  } else {
    header = ["Appeal", "Status", "Filed", "Decided", "Days open", "Reasons"];
    rows = docs<AppealDoc>(c.app, F4B.appeal).map((a) => [
      a.id,
      a.status,
      a.filedAt.slice(0, 10),
      a.decidedAt?.slice(0, 10) ?? "",
      Math.round(((a.decidedAt ? Date.parse(a.decidedAt) : t) - Date.parse(a.filedAt)) / DAY_MS),
      a.grounds.map((g) => g.code).join("; "),
    ]);
  }
  c.app.rt.audit({
    actor: c.actor.id,
    action: "report.export",
    entity: "report",
    entityId: kind,
    data: { rows: rows.length },
  });
  return { filename: `poe-${kind}-${day}.csv`, rows: rows.length, csv: toCsv(header, rows) };
}

/** What can be exported, and how many rows each report would hold right now. */
export function reportsIndex(c: Ctx) {
  requireCoordinator(c);
  const audit = c.app.store
    .list<{
      at: string;
      payload: { action?: string; actor?: string; entityId?: string; data?: { rows?: number } };
    }>(C.audit)
    .filter((x) => x.doc.payload?.action === "report.export")
    .sort((a, b) => b.id.localeCompare(a.id))
    .slice(0, 8);
  return {
    reports: [
      { kind: "learners", rows: portfolios(c).length },
      { kind: "reviews", rows: c.app.store.list(C.review).length },
      { kind: "appeals", rows: c.app.store.list(F4B.appeal).length },
    ],
    recent: audit.map((x) => ({
      at: x.doc.at,
      kind: x.doc.payload?.entityId ?? "",
      by: x.doc.payload?.actor ?? "",
      rows: x.doc.payload?.data?.rows ?? 0,
    })),
  };
}
