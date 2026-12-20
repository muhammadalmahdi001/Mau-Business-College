import { delta, lastDays, pct, streak, type Ctx } from "../dash-kit";
import * as L from "../learner";
import { computeBadges } from "./achievements";
import { coverageAsOf, coverageSeries, deadlines } from "./coverage";
import { buildEvents, evidenceCountsByDay, learnerActiveDays, loadWorld } from "./events";
import { goalSummary } from "./goals";
import { C } from "../../runtime/collections";
import { addDays } from "../dash-kit";

/* ------------------------------------------------------------------------------------------------
 * The learner's home dashboard: one model, built from the same facts as every other learner screen.
 * Nothing here is a decision. Coverage is "evidence accepted so far", and the client labels it
 * provisional until the portfolio is verified.
 * ---------------------------------------------------------------------------------------------- */

const MIX_STATUSES = ["accepted", "waiting", "returned", "draft"] as const;

export function dashboard(c: Ctx) {
  const w = loadWorld(c);
  const events = buildEvents(w);
  const home = L.home(c);
  const today = w.today;
  const weekAgo = addDays(today, -7);

  const nowCov = coverageAsOf(w, today);
  const thenCov = coverageAsOf(w, weekAgo);
  const series = coverageSeries(w, 12);

  const days = learnerActiveDays(events);
  const st = streak(days, today);
  const perDay = evidenceCountsByDay(events);
  const last14 = lastDays(today, 14);
  const addedLast7 = last14.slice(-7).reduce((n, d) => n + (perDay[d] ?? 0), 0);
  const addedPrev7 = last14.slice(0, 7).reduce((n, d) => n + (perDay[d] ?? 0), 0);

  const live = w.facts.evidence.filter(
    (e) => e.status !== "withdrawn" && e.status !== "superseded",
  );
  const byStatus = Object.fromEntries(
    MIX_STATUSES.map((s) => [s, live.filter((e) => (L.VIEW[e.status] ?? "draft") === s).length]),
  );
  const byKind = ["image", "video", "audio", "document"].map((k) => ({
    kind: k,
    count: live.filter((e) => L.KIND(e.mime) === k).length,
  }));

  const plan = planFor(w);
  const radar = w.units.map((u) => ({
    id: u.id,
    code: u.code,
    title: u.title,
    pct: u.pct,
    waitingPct: pct(u.waiting, u.total),
    total: u.total,
    covered: u.covered,
    target: plan,
  }));

  const dl = deadlines(w);
  const badges = computeBadges(w, events);
  const goal = goalSummary(w);
  const ready = L.readiness(c, w.portfolio, w.facts);

  const people = {
    assessor: w.portfolio.assessorId ? L.nameOf(c, w.portfolio.assessorId) : null,
    trainer: w.portfolio.trainerId ? L.nameOf(c, w.portfolio.trainerId) : null,
  };

  const unread = w.facts.feedback.filter((f) => !f.acknowledgedAt);
  const feedback = unread.slice(0, 3).map((f) => ({
    id: f.id,
    at: f.givenAt,
    from: L.nameOf(c, f.from),
    text: f.text,
    nextStep: f.nextStep,
    about: w.facts.evidence.find((e) => e.id === f.evidenceId)?.title ?? null,
  }));

  const results = w.decisions.slice(0, 4).map((d) => {
    const crit = w.facts.criteria.find((k) => k.id === d.criterionId);
    return {
      id: d.id,
      outcome: d.outcome,
      at: d.decidedAt,
      criterion: crit ? { code: crit.code ?? crit.id, text: crit.text } : null,
    };
  });

  const reviewOpen =
    c.app.store.list<any>(C.review, (r) => r.portfolioId === w.portfolio.id && r.status === "open")
      .length > 0;

  return {
    asOf: w.nowIso,
    name: home.name,
    firstName: home.firstName,
    portfolio: {
      id: w.portfolio.id,
      state: w.portfolio.state,
      targetDate: w.portfolio.dueAt ?? null,
      createdAt: w.portfolio.createdAt,
      inReview: reviewOpen,
    },
    coverage: {
      pct: nowCov.pct,
      covered: nowCov.covered,
      total: nowCov.total,
      delta: delta(nowCov.pct, thenCov.pct),
      series: series.points,
      waiting: w.units.reduce((n, u) => n + u.waiting, 0),
      missing: w.units.reduce((n, u) => n + u.missing, 0),
      plannedPct: plan,
    },
    momentum: {
      streak: st,
      addedLast7,
      addedPrev7,
      activeDays30: lastDays(today, 30).filter((d) => days.includes(d)).length,
      perDay,
      last14: last14.map((d) => ({ x: d, y: perDay[d] ?? 0 })),
    },
    mix: { byStatus, byKind, total: live.length },
    radar,
    deadlines: dl.slice(0, 6),
    overdue: dl.filter((d) => d.overdue).length,
    next: home.next,
    moreNext: home.moreNext,
    readiness: {
      ready: ready.ready,
      blockers: ready.blockers,
      declarationSignedAt: ready.declarationSignedAt,
    },
    returned: home.returned,
    feedback,
    feedbackUnread: unread.length,
    results,
    achievements: {
      earned: badges.filter((b) => b.earned).length,
      total: badges.length,
      nearest: badges
        .filter((b) => !b.earned && b.current > 0)
        .sort((a, b) => b.current / b.target - a.current / a.target)
        .slice(0, 3),
      latest: badges
        .filter((b) => b.earned && b.earnedOn)
        .sort((a, b) => String(b.earnedOn).localeCompare(String(a.earnedOn)))
        .slice(0, 2),
    },
    goal: {
      perWeek: goal.goal?.perWeek ?? null,
      thisWeek: goal.thisWeek,
      streakWeeks: goal.streakWeeks,
    },
    people,
    recent: events.slice(0, 8),
    provisional: w.portfolio.state !== "verified",
  };
}

/** Where a straight-line plan from the portfolio start to its due date would put the learner today, or null with no due date. */
export function planFor(w: ReturnType<typeof loadWorld>): number | null {
  if (!w.portfolio.dueAt) return null;
  const start = w.portfolio.createdAt.slice(0, 10);
  const end = w.portfolio.dueAt.slice(0, 10);
  const span = Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000));
  const elapsed = Math.round((Date.parse(w.today) - Date.parse(start)) / 86_400_000);
  return Math.max(0, Math.min(100, Math.round((elapsed / span) * 100)));
}
