import { addDays, daysBetween, lastWeeks, pct, type Series } from "../dash-kit";
import * as L from "../learner";
import type { LearnerWorld } from "./events";

/** What was covered at the end of a given day, judged by when each accepted piece of evidence was added. */
export function coverageAsOf(
  w: LearnerWorld,
  endDay: string,
): { covered: number; total: number; pct: number } {
  const cutoff = `${endDay}T23:59:59.999Z`;
  const evidence = w.facts.evidence.filter(
    (e) => (e.submittedAt ?? e.collectedAt ?? "9") <= cutoff,
  );
  const by = L.evidenceByCriterion({ ...w.facts, evidence });
  const required = w.facts.criteria;
  const covered = required.filter((k) => L.criterionState(by.get(k.id)) === "covered").length;
  return { covered, total: required.length, pct: pct(covered, required.length) };
}

/** Weekly coverage for the last `n` weeks (end of each week, never in the future), oldest first. */
export function coverageSeries(w: LearnerWorld, n = 12): Series {
  const weeks = lastWeeks(w.today, n);
  return {
    label: "coverage",
    points: weeks.map((wk) => {
      const end = addDays(wk, 6) > w.today ? w.today : addDays(wk, 6);
      return { x: wk, y: coverageAsOf(w, end).pct };
    }),
  };
}

export interface Deadline {
  id: string;
  day: string;
  kind: "portfolio_due" | "task_due" | "review_due";
  params: Record<string, unknown>;
  daysLeft: number;
  overdue: boolean;
  route: string;
}

/** Everything the learner has a date for, soonest first. Overdue items stay on the list until they are dealt with. */
export function deadlines(w: LearnerWorld): Deadline[] {
  const out: Deadline[] = [];
  const mk = (d: Omit<Deadline, "daysLeft" | "overdue">) =>
    out.push({ ...d, daysLeft: daysBetween(w.today, d.day), overdue: d.day < w.today });
  if (w.portfolio.dueAt && ["active", "returned"].includes(w.portfolio.state)) {
    mk({
      id: "portfolio",
      day: w.portfolio.dueAt.slice(0, 10),
      kind: "portfolio_due",
      params: { state: w.portfolio.state },
      route: "/portfolio/submit",
    });
  }
  for (const t of w.tasks) {
    if (!t.dueOn) continue;
    const status = w.taskStatus.get(t.id) ?? "not_started";
    if (["assessed", "waived"].includes(status)) continue;
    mk({
      id: `task:${t.id}`,
      day: t.dueOn,
      kind: "task_due",
      params: { taskId: t.id, title: t.title, status },
      route: "/progress",
    });
  }
  const reviews = w.c.app.store
    .list<{
      portfolioId: string;
      dueAt: string;
      status: string;
    }>("poe.review", (r) => r.portfolioId === w.portfolio.id && r.status === "open")
    .map((x) => x.doc);
  for (const r of reviews)
    mk({
      id: `review:${r.dueAt}`,
      day: r.dueAt.slice(0, 10),
      kind: "review_due",
      params: {},
      route: "/feedback",
    });
  return out.sort((a, b) => a.day.localeCompare(b.day));
}
