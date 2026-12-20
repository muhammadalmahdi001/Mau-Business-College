import { forbidden } from "../core/service";
import { C } from "../runtime/collections";
import {
  DAY_MS,
  type DecisionDoc,
  type PersonDoc,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "../runtime/domain";
import * as L from "./learner";
import { isCoordinator, type Ctx } from "./review";

/* ------------------------------------------------------------------------------------------------
 * Programme coordinator read models: the cohort overview, the learner list and assessor workload.
 * All numbers are computed from the same records and rules the learner and assessor screens use
 * (criterion coverage comes from accepted evidence, never from a separate counter).
 * ---------------------------------------------------------------------------------------------- */

/** Programme names are institution data kept in `curriculum.programmes`; until one is set the id is shown. */
export const PROGRAMMES = "curriculum.programmes";
export interface ProgrammeDoc {
  id: string;
  name: string;
  cohort?: string;
}
export const INACTIVE_DAYS = 14;
export const BEHIND_PCT = 50;
export const BEHIND_WINDOW_DAYS = 21;
const LIVE_STATES = new Set(["active", "submitted", "under_review", "returned", "verified"]);

function need(c: Ctx) {
  if (!isCoordinator(c.actor)) throw forbidden("coordinators only");
}

/** Programmes the coordinator looks after: their own list, or every programme when none is set. */
function scope(c: Ctx): { ids: string[] | null } {
  const s = c.app.store.get<StaffDoc>(C.staff, c.actor.id);
  return { ids: s?.programmes?.length ? s.programmes : null };
}
function portfoliosInScope(c: Ctx): PortfolioDoc[] {
  const { ids } = scope(c);
  return c.app.store
    .list<PortfolioDoc>(
      C.portfolio,
      (p) => LIVE_STATES.has(p.state) && (!ids || ids.includes(p.programmeId)),
    )
    .map((x) => x.doc);
}

export interface Row {
  p: PortfolioDoc;
  name: string;
  total: number;
  covered: number;
  waiting: number;
  units: Map<string, { total: number; covered: number; waiting: number }>;
  idleDays: number | null;
}
export function measure(c: Ctx, p: PortfolioDoc, t: number): Row {
  const f = L.loadFacts(c, p);
  const by = L.evidenceByCriterion(f);
  const units = new Map<string, { total: number; covered: number; waiting: number }>();
  let covered = 0;
  let waiting = 0;
  for (const k of f.criteria) {
    const s = L.criterionState(by.get(k.id));
    const u = units.get(k.unitId) ?? { total: 0, covered: 0, waiting: 0 };
    u.total++;
    if (s === "covered") {
      covered++;
      u.covered++;
    } else if (s === "waiting") {
      waiting++;
      u.waiting++;
    }
    units.set(k.unitId, u);
  }
  const last =
    p.lastActivityAt ??
    p.submittedAt ??
    f.evidence
      .map((e) => e.collectedAt)
      .sort()
      .pop() ??
    null;
  return {
    p,
    name: L.nameOf(c, p.learnerId) ?? p.learnerId,
    total: f.criteria.length,
    covered,
    waiting,
    units,
    idleDays: last ? Math.floor((t - Date.parse(last)) / DAY_MS) : null,
  };
}
export const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);

export function coordinatorOverview(c: Ctx) {
  need(c);
  const t = c.app.rt.clock().getTime();
  const ports = portfoliosInScope(c);
  const rows = ports.map((p) => measure(c, p, t));
  const ids = new Set(ports.map((p) => p.id));
  const reviews = c.app.store
    .list<ReviewDoc>(C.review, (r) => r.status === "open" && ids.has(r.portfolioId))
    .map((x) => x.doc);
  const decisions = c.app.store
    .list<DecisionDoc>(C.decision, (d) => d.status !== "corrected" && ids.has(d.portfolioId))
    .map((x) => x.doc);
  const thisWeek = decisions.filter((d) => t - Date.parse(d.decidedAt) < 7 * DAY_MS).length;
  const lastWeek = decisions.filter((d) => {
    const a = t - Date.parse(d.decidedAt);
    return a >= 7 * DAY_MS && a < 14 * DAY_MS;
  }).length;
  const total = rows.reduce((s, r) => s + r.total, 0);
  const covered = rows.reduce((s, r) => s + r.covered, 0);
  const oldest = reviews.length
    ? Math.max(...reviews.map((r) => Math.floor((t - Date.parse(r.assignedAt)) / DAY_MS)))
    : 0;

  const attention: Array<{
    learnerId: string;
    portfolioId: string;
    name: string;
    kind: "overdue" | "inactive" | "behind";
    params: Record<string, unknown>;
  }> = [];
  for (const r of rows) {
    const review = reviews.find((x) => x.portfolioId === r.p.id);
    const od = review ? Math.floor((t - Date.parse(review.dueAt)) / DAY_MS) : 0;
    if (od > 0)
      attention.push({
        learnerId: r.p.learnerId,
        portfolioId: r.p.id,
        name: r.name,
        kind: "overdue",
        params: { days: od },
      });
    else if (r.idleDays !== null && r.idleDays >= INACTIVE_DAYS && r.p.state === "active")
      attention.push({
        learnerId: r.p.learnerId,
        portfolioId: r.p.id,
        name: r.name,
        kind: "inactive",
        params: { days: r.idleDays },
      });
    else if (
      r.p.dueAt &&
      r.p.state === "active" &&
      Date.parse(r.p.dueAt) - t < BEHIND_WINDOW_DAYS * DAY_MS &&
      pct(r.covered, r.total) < BEHIND_PCT
    )
      attention.push({
        learnerId: r.p.learnerId,
        portfolioId: r.p.id,
        name: r.name,
        kind: "behind",
        params: { target: r.p.dueAt, percent: pct(r.covered, r.total) },
      });
  }
  const unitDocs = new Map<string, { id: string; code: string | null; title: string }>();
  const agg = new Map<string, { total: number; covered: number; waiting: number }>();
  for (const r of rows) {
    const f = L.loadFacts(c, r.p);
    for (const u of f.units) unitDocs.set(u.id, { id: u.id, code: u.code ?? null, title: u.title });
    for (const [uid, v] of r.units) {
      const a = agg.get(uid) ?? { total: 0, covered: 0, waiting: 0 };
      a.total += v.total;
      a.covered += v.covered;
      a.waiting += v.waiting;
      agg.set(uid, a);
    }
  }
  const units = [...agg.entries()]
    .map(([id, a]) => ({
      ...(unitDocs.get(id) ?? { id, code: null, title: id }),
      coveredPercent: pct(a.covered, a.total),
      waitingPercent: pct(a.waiting, a.total),
    }))
    .sort((a, b) => (a.code ?? a.id).localeCompare(b.code ?? b.id, undefined, { numeric: true }));
  const open = new Map<string, number>();
  for (const r of c.app.store.list<ReviewDoc>(C.review, (x) => x.status === "open"))
    open.set(r.doc.assessorId, (open.get(r.doc.assessorId) ?? 0) + 1);
  const { ids: pids } = scope(c);
  const assessors = c.app.store
    .list<StaffDoc>(
      C.staff,
      (s) =>
        s.active &&
        s.roles.some((r) => ["internal_assessor", "rpl_assessor"].includes(r)) &&
        (!pids || !s.programmes?.length || s.programmes.some((x) => pids.includes(x))),
    )
    .map(({ doc: s }) => ({
      id: s.id,
      name: s.name,
      open: open.get(s.id) ?? 0,
      capacity: s.capacity,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const prog = (pids ?? [...new Set(ports.map((p) => p.programmeId))]).map(
    (id) => c.app.store.get<ProgrammeDoc>(PROGRAMMES, id) ?? { id, name: id, cohort: undefined },
  );
  return {
    programmes: prog.map((p) => ({ id: p.id, name: p.name, cohort: p.cohort ?? null })),
    counts: { learners: rows.length, assessors: assessors.length },
    updatedAt: c.app.rt.clock().toISOString(),
    kpis: {
      criteriaCovered: { percent: pct(covered, total), total, covered },
      waitingForReview: { count: reviews.length, oldestDays: oldest },
      atRisk: { count: attention.length },
      decidedThisWeek: { count: thisWeek, lastWeek },
    },
    units,
    attention: attention.slice(0, 8),
    assessors,
  };
}

export function coordinatorLearners(c: Ctx, query: URLSearchParams) {
  need(c);
  const t = c.app.rt.clock().getTime();
  const q = (query.get("q") ?? "").trim().toLowerCase();
  const filter = query.get("filter") ?? "all";
  const reviews = new Map(
    c.app.store
      .list<ReviewDoc>(C.review, (r) => r.status === "open")
      .map((x) => [x.doc.portfolioId, x.doc] as const),
  );
  let rows = portfoliosInScope(c).map((p) => {
    const m = measure(c, p, t);
    const rv = reviews.get(p.id);
    const od = rv ? Math.floor((t - Date.parse(rv.dueAt)) / DAY_MS) : 0;
    const person = c.app.store.get<PersonDoc>(C.person, p.learnerId);
    return {
      portfolioId: p.id,
      learner: {
        id: p.learnerId,
        name: m.name,
        registrationNo: person?.registrationNo ?? p.registrationNo ?? null,
      },
      state: p.state,
      coveredPercent: pct(m.covered, m.total),
      covered: m.covered,
      total: m.total,
      waiting: m.waiting,
      idleDays: m.idleDays,
      assessor: { id: p.assessorId ?? null, name: L.nameOf(c, p.assessorId) },
      overdueDays: Math.max(0, od),
      trainer: L.nameOf(c, p.trainerId),
    };
  });
  const counts = {
    all: rows.length,
    review: rows.filter((r) => r.state === "under_review").length,
    overdue: rows.filter((r) => r.overdueDays > 0).length,
    inactive: rows.filter(
      (r) => r.state === "active" && r.idleDays !== null && r.idleDays >= INACTIVE_DAYS,
    ).length,
  };
  if (filter === "review") rows = rows.filter((r) => r.state === "under_review");
  else if (filter === "overdue") rows = rows.filter((r) => r.overdueDays > 0);
  else if (filter === "inactive")
    rows = rows.filter(
      (r) => r.state === "active" && r.idleDays !== null && r.idleDays >= INACTIVE_DAYS,
    );
  if (q)
    rows = rows.filter((r) =>
      `${r.learner.name} ${r.learner.registrationNo ?? ""}`.toLowerCase().includes(q),
    );
  rows.sort((a, b) => a.learner.name.localeCompare(b.learner.name));
  return { counts, rows };
}

export function coordinatorAssessors(c: Ctx) {
  need(c);
  const t = c.app.rt.clock().getTime();
  const { ids: pids } = scope(c);
  const reviews = c.app.store
    .list<ReviewDoc>(C.review, (r) => r.status === "open")
    .map((x) => x.doc);
  const rows = c.app.store
    .list<StaffDoc>(
      C.staff,
      (s) =>
        s.roles.some((r) =>
          ["internal_assessor", "rpl_assessor", "external_assessor"].includes(r),
        ) &&
        (!pids || !s.programmes?.length || s.programmes.some((x) => pids.includes(x))),
    )
    .map(({ doc: s }) => {
      const mine = reviews.filter((r) => r.assessorId === s.id);
      const overdue = mine.filter((r) => Date.parse(r.dueAt) < t).length;
      const done = c.app.store.list<DecisionDoc>(
        C.decision,
        (d) =>
          d.decidedBy === s.id &&
          d.status !== "corrected" &&
          t - Date.parse(d.decidedAt) < 7 * DAY_MS,
      ).length;
      return {
        id: s.id,
        name: s.name,
        email: s.email ?? null,
        active: s.active,
        capacity: s.capacity,
        open: mine.length,
        overdue,
        decidedThisWeek: done,
        portfolios: mine.map((r) => ({
          portfolioId: r.portfolioId,
          learner:
            L.nameOf(c, c.app.store.get<PortfolioDoc>(C.portfolio, r.portfolioId)?.learnerId) ??
            r.portfolioId,
          dueAt: r.dueAt,
        })),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return { rows };
}
