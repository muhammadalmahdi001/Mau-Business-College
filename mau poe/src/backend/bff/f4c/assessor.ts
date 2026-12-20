import { forbidden } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import {
  DAY_MS,
  type DecisionDoc,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "../../runtime/domain";
import type { FeedbackDoc } from "../../services/cont/POE-CONT-004";
import {
  avg,
  clampInt,
  clock,
  countByWeek,
  delta,
  docs,
  groupBy,
  isoDay,
  lastWeeks,
  median,
  pct,
  round1,
  seriesFrom,
  sum,
  weekStart,
  type Ctx,
} from "../dash-kit";
import * as L from "../learner";

/* ------------------------------------------------------------------------------------------------
 * Assessor dashboards. Everything is counted from reviews, decisions and feedback the assessor really
 * handled. Nothing here ranks assessors against each other: that is the verifier's and coordinator's view.
 * ---------------------------------------------------------------------------------------------- */

const ASSESSORS = ["internal_assessor", "rpl_assessor", "external_assessor"];
export function requireAssessor(c: Ctx): void {
  if (!c.actor.roles.some((r) => ASSESSORS.includes(r)))
    throw forbidden("this screen is for assessors");
}

export interface AssessorFacts {
  today: string;
  nowMs: number;
  staff: StaffDoc | null;
  open: ReviewDoc[];
  done: ReviewDoc[];
  decisions: DecisionDoc[];
  feedback: FeedbackDoc[];
}

export function assessorFacts(c: Ctx): AssessorFacts {
  const me = c.actor.id;
  const reviews = docs<ReviewDoc>(c.app, C.review, (r) => r.assessorId === me);
  return {
    today: isoDay(clock(c)),
    nowMs: clock(c).getTime(),
    staff: c.app.store.get<StaffDoc>(C.staff, me) ?? null,
    open: reviews.filter((r) => r.status === "open"),
    done: reviews.filter((r) => r.status === "complete" && r.completedAt),
    decisions: docs<DecisionDoc>(c.app, C.decision, (d) => d.decidedBy === me),
    feedback: docs<FeedbackDoc>(c.app, C2.feedback, (f) => f.from === me && !f.withdrawnAt),
  };
}

const ageBucket = (days: number): "fresh" | "week" | "stale" =>
  days <= 2 ? "fresh" : days <= 7 ? "week" : "stale";

export function assessorDashboard(c: Ctx) {
  requireAssessor(c);
  const f = assessorFacts(c);
  const weeks = lastWeeks(f.today, 8);
  const decisionsByWeek = countByWeek(
    f.decisions.map((d) => d.decidedAt),
    weeks,
  );
  const feedbackByWeek = countByWeek(
    f.feedback.map((x) => x.givenAt),
    weeks,
  );
  const thisWeek = weeks[weeks.length - 1];
  const lastWeek = weeks[weeks.length - 2];

  const due = f.open.map((r) => ({ r, days: Math.ceil((Date.parse(r.dueAt) - f.nowMs) / DAY_MS) }));
  const overdue = due.filter((x) => x.days < 0);
  const dueSoon = due.filter((x) => x.days >= 0 && x.days <= 2);
  const ages = f.open.map((r) =>
    Math.max(0, Math.floor((f.nowMs - Date.parse(r.assignedAt)) / DAY_MS)),
  );
  const turnaround = f.done.map(
    (r) => (Date.parse(r.completedAt!) - Date.parse(r.assignedAt)) / DAY_MS,
  );
  const recentTurn = f.done
    .filter((r) => Date.parse(r.completedAt!) >= f.nowMs - 28 * DAY_MS)
    .map((r) => (Date.parse(r.completedAt!) - Date.parse(r.assignedAt)) / DAY_MS);
  const onTime = f.done.filter((r) => Date.parse(r.completedAt!) <= Date.parse(r.dueAt));
  const finalDecisions = f.decisions.filter((d) => d.status !== "recommended");
  const outcomes = groupBy(finalDecisions, (d) => d.outcome);
  const corrected = f.decisions.filter((d) => d.status === "corrected").length;

  const queue = f.open
    .map((r) => {
      const p = c.app.store.get<PortfolioDoc>(C.portfolio, r.portfolioId);
      return {
        portfolioId: r.portfolioId,
        learner: p ? (L.nameOf(c, p.learnerId) ?? p.learnerId) : r.portfolioId,
        dueAt: r.dueAt,
        daysLeft: Math.ceil((Date.parse(r.dueAt) - f.nowMs) / DAY_MS),
        assigned: r.assignedAt,
        escalation: r.escalationLevel,
      };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 6);

  const capacity = f.staff?.capacity ?? 0;
  return {
    updatedAt: clock(c).toISOString(),
    workload: {
      open: f.open.length,
      capacity,
      usedPct: capacity ? pct(f.open.length, capacity) : null,
      overdue: overdue.length,
      dueSoon: dueSoon.length,
    },
    thisWeek: {
      decisions: delta(decisionsByWeek[thisWeek] ?? 0, decisionsByWeek[lastWeek] ?? 0),
      feedback: delta(feedbackByWeek[thisWeek] ?? 0, feedbackByWeek[lastWeek] ?? 0),
    },
    perWeek: weeks.map((w) => ({
      weekStart: w,
      decisions: decisionsByWeek[w] ?? 0,
      feedback: feedbackByWeek[w] ?? 0,
    })),
    spark: seriesFrom("decisions", weeks, decisionsByWeek),
    ageing: {
      fresh: ages.filter((a) => ageBucket(a) === "fresh").length,
      week: ages.filter((a) => ageBucket(a) === "week").length,
      stale: ages.filter((a) => ageBucket(a) === "stale").length,
    },
    turnaround: {
      medianDays: median(turnaround) === null ? null : round1(median(turnaround)!),
      recentMedianDays: median(recentTurn) === null ? null : round1(median(recentTurn)!),
      meanDays: avg(turnaround) === null ? null : round1(avg(turnaround)!),
      completed: f.done.length,
      onTimePct: f.done.length ? pct(onTime.length, f.done.length) : null,
    },
    outcomes: {
      competent: (outcomes.competent ?? []).length,
      notYet: (outcomes.not_yet_competent ?? []).length,
      other:
        finalDecisions.length -
        (outcomes.competent ?? []).length -
        (outcomes.not_yet_competent ?? []).length,
      corrected,
      total: finalDecisions.length,
    },
    feedback: {
      given: f.feedback.length,
      acknowledged: f.feedback.filter((x) => x.acknowledgedAt).length,
      awaiting: f.feedback.filter((x) => !x.acknowledgedAt).length,
      readPct: f.feedback.length
        ? pct(f.feedback.filter((x) => x.acknowledgedAt).length, f.feedback.length)
        : null,
    },
    queue,
    totals: {
      decisions: f.decisions.length,
      learners: new Set(f.decisions.map((d) => d.portfolioId)).size,
    },
  };
}

/** Every decision the assessor recorded, newest first, with a month and outcome filter. */
export function assessorDecisions(c: Ctx, query: URLSearchParams) {
  requireAssessor(c);
  const f = assessorFacts(c);
  const outcome = query.get("outcome");
  const limit = clampInt(query.get("limit"), 25, 5, 100);
  const offset = clampInt(query.get("offset"), 0, 0, 100000);
  let rows = [...f.decisions].sort((a, b) => b.decidedAt.localeCompare(a.decidedAt));
  if (outcome) rows = rows.filter((d) => d.outcome === outcome);
  const crit = new Map(
    c.app.store
      .list<{ id: string; code: string; text: string }>("curriculum.criteria")
      .map((x) => [x.id, x.doc]),
  );
  const out = rows.slice(offset, offset + limit).map((d) => {
    const p = c.app.store.get<PortfolioDoc>(C.portfolio, d.portfolioId);
    const k = d.criterionId ? crit.get(d.criterionId) : undefined;
    return {
      id: d.id,
      portfolioId: d.portfolioId,
      learner: p ? (L.nameOf(c, p.learnerId) ?? p.learnerId) : d.portfolioId,
      criterion: k ? { code: k.code, text: k.text } : null,
      outcome: d.outcome,
      status: d.status,
      revision: d.revision,
      decidedAt: d.decidedAt,
      rationale: d.rationale ?? null,
    };
  });
  const byMonth = groupBy(f.decisions, (d) => d.decidedAt.slice(0, 7));
  return {
    items: out,
    total: rows.length,
    next: offset + limit < rows.length ? offset + limit : null,
    counts: {
      all: f.decisions.length,
      competent: f.decisions.filter((d) => d.outcome === "competent").length,
      not_yet_competent: f.decisions.filter((d) => d.outcome === "not_yet_competent").length,
    },
    months: Object.entries(byMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-6)
      .map(([month, list]) => ({
        month,
        count: list.length,
        notYet: list.filter((d) => d.outcome === "not_yet_competent").length,
      })),
    rationaleMedianChars: median(f.decisions.map((d) => (d.rationale ?? "").length)) ?? 0,
    sum: sum(f.decisions.map((d) => d.revision)),
  };
}

/** The learners this assessor looks after, with where each one stands. */
export function assessorLearners(c: Ctx) {
  requireAssessor(c);
  const me = c.actor.id;
  const t = clock(c).getTime();
  const ps = docs<PortfolioDoc>(
    c.app,
    C.portfolio,
    (p) => p.assessorId === me && !["archived", "withdrawn"].includes(p.state),
  );
  const rows = ps.map((p) => {
    const facts = L.loadFacts(c, p);
    const by = L.evidenceByCriterion(facts);
    let covered = 0;
    let waiting = 0;
    for (const k of facts.criteria) {
      const s = L.criterionState(by.get(k.id));
      if (s === "covered") covered++;
      else if (s === "waiting") waiting++;
    }
    const last =
      p.lastActivityAt ??
      facts.evidence
        .map((e) => e.collectedAt)
        .sort()
        .pop() ??
      null;
    return {
      portfolioId: p.id,
      name: L.nameOf(c, p.learnerId) ?? p.learnerId,
      state: p.state,
      total: facts.criteria.length,
      covered,
      waiting,
      coveredPct: pct(covered, facts.criteria.length),
      idleDays: last ? Math.floor((t - Date.parse(last)) / DAY_MS) : null,
      dueAt: p.dueAt ?? null,
    };
  });
  rows.sort((a, b) => b.waiting - a.waiting || (b.idleDays ?? 0) - (a.idleDays ?? 0));
  const buckets = [0, 25, 50, 75].map((lo) => ({
    label: `${lo}–${lo === 75 ? 100 : lo + 24}`,
    value: rows.filter((r) => r.coveredPct >= lo && r.coveredPct < (lo === 75 ? 101 : lo + 25))
      .length,
  }));
  return {
    learners: rows,
    buckets,
    totals: {
      learners: rows.length,
      waiting: sum(rows.map((r) => r.waiting)),
      idle: rows.filter((r) => (r.idleDays ?? 0) >= 14).length,
      weekStart: weekStart(clock(c)),
    },
  };
}
