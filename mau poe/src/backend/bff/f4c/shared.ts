import type { PoeApp } from "../../runtime/app";
import { C } from "../../runtime/collections";
import { DAY_MS, type DecisionDoc, type PortfolioDoc, type StaffDoc } from "../../runtime/domain";
import {
  addDays,
  clampInt,
  delta,
  isoDay,
  lastWeeks,
  median,
  weekStart,
  type Delta,
} from "../dash-kit";
import type { Ctx } from "../learner";

/* ------------------------------------------------------------------------------------------------
 * Helpers shared by the assessor, verifier and trainer dashboards (batch F4, stream C).
 * Everything here is arithmetic over stored documents: windows of weeks, ageing buckets, medians.
 * ---------------------------------------------------------------------------------------------- */

export const ASSESSOR_ROLES = ["internal_assessor", "rpl_assessor", "external_assessor"];
export const VERIFIER_ROLES = ["internal_verifier", "external_verifier"];

/** The weeks a dashboard looks at. Only 4, 12 and 26 are offered, so a stray query value falls back to 12. */
export interface Window {
  weeks: number;
  /** Week-start keys (Monday), oldest first. */
  keys: string[];
  /** Start of the first week, in ms. */
  fromMs: number;
  /** Start of the window of the same length just before this one, in ms. */
  prevFromMs: number;
  nowMs: number;
  today: string;
}

export function windowOf(c: Ctx, query: URLSearchParams): Window {
  const asked = clampInt(query.get("weeks"), 12, 4, 26);
  const weeks = asked <= 4 ? 4 : asked <= 12 ? 12 : 26;
  const now = c.app.rt.clock();
  const keys = lastWeeks(now, weeks);
  const fromMs = Date.parse(keys[0]);
  return {
    weeks,
    keys,
    fromMs,
    prevFromMs: fromMs - weeks * 7 * DAY_MS,
    nowMs: now.getTime(),
    today: isoDay(now),
  };
}

export const inWindow = (w: Window, iso: string | undefined | null): boolean =>
  !!iso && Date.parse(iso) >= w.fromMs && Date.parse(iso) <= w.nowMs;
export const inPrevious = (w: Window, iso: string | undefined | null): boolean =>
  !!iso && Date.parse(iso) >= w.prevFromMs && Date.parse(iso) < w.fromMs;

/** Counts an item list per week-start key of the window. */
export function weekly<T>(
  w: Window,
  items: T[],
  at: (x: T) => string | undefined | null,
  pick: (x: T) => string = () => "count",
) {
  const rows = w.keys.map((k) => ({ week: k, parts: {} as Record<string, number> }));
  const index = new Map(rows.map((r) => [r.week, r]));
  for (const item of items) {
    const when = at(item);
    if (!when) continue;
    const row = index.get(weekStart(when));
    if (!row) continue;
    const key = pick(item);
    row.parts[key] = (row.parts[key] ?? 0) + 1;
  }
  return rows;
}

/** Compares this window with the one before it. */
export function windowDelta<T>(
  w: Window,
  items: T[],
  at: (x: T) => string | undefined | null,
): Delta {
  return delta(
    items.filter((x) => inWindow(w, at(x))).length,
    items.filter((x) => inPrevious(w, at(x))).length,
  );
}

export const AGE_BUCKETS = ["d0_2", "d3_5", "d6_10", "d11_plus"] as const;
export type AgeBucket = (typeof AGE_BUCKETS)[number];
export const bucketOf = (days: number): AgeBucket =>
  days <= 2 ? "d0_2" : days <= 5 ? "d3_5" : days <= 10 ? "d6_10" : "d11_plus";

export function ageing(daysList: number[]): Array<{ bucket: AgeBucket; count: number }> {
  const counts: Record<AgeBucket, number> = { d0_2: 0, d3_5: 0, d6_10: 0, d11_plus: 0 };
  for (const d of daysList) counts[bucketOf(Math.max(0, d))]++;
  return AGE_BUCKETS.map((bucket) => ({ bucket, count: counts[bucket] }));
}

export const daysSince = (nowMs: number, iso: string): number =>
  Math.max(0, Math.floor((nowMs - Date.parse(iso)) / DAY_MS));
export const round1 = (n: number): number => Math.round(n * 10) / 10;
export const medianDays = (xs: number[]): number | null => {
  const m = median(xs);
  return m === null ? null : round1(m);
};

/** The moment a portfolio was handed in before `beforeIso`: the last "submitted" step in its history, else its submission date. */
export function submittedBefore(p: PortfolioDoc, beforeIso: string): string | null {
  const steps = (p.stateHistory ?? [])
    .filter((s) => s.to === "submitted" && s.at <= beforeIso)
    .map((s) => s.at)
    .sort();
  return (
    steps[steps.length - 1] ?? (p.submittedAt && p.submittedAt <= beforeIso ? p.submittedAt : null)
  );
}

/** Days from hand-in to the first decision recorded after it, one figure per portfolio. */
export function turnaroundByPortfolio(
  portfolios: Map<string, PortfolioDoc>,
  decisions: DecisionDoc[],
): Array<{ portfolioId: string; days: number; decidedAt: string }> {
  const first = new Map<string, DecisionDoc[]>();
  for (const d of decisions) first.set(d.portfolioId, [...(first.get(d.portfolioId) ?? []), d]);
  const out: Array<{ portfolioId: string; days: number; decidedAt: string }> = [];
  for (const [pid, list] of first) {
    const p = portfolios.get(pid);
    if (!p) continue;
    const sorted = [...list].sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));
    for (const d of sorted) {
      const from = submittedBefore(p, d.decidedAt);
      if (!from) continue;
      out.push({
        portfolioId: pid,
        days: Math.max(0, round1((Date.parse(d.decidedAt) - Date.parse(from)) / DAY_MS)),
        decidedAt: d.decidedAt,
      });
      break;
    }
  }
  return out;
}

export function staffName(app: PoeApp, id: string | null | undefined): string | null {
  if (!id) return null;
  return (
    app.store.get<StaffDoc>(C.staff, id)?.name ??
    app.store.get<{ name: string }>(C.person, id)?.name ??
    id
  );
}

/** Decisions that still stand (corrected ones are history). */
export function standingDecisions(app: PoeApp, pred?: (d: DecisionDoc) => boolean): DecisionDoc[] {
  return app.store
    .list<DecisionDoc>(C.decision, (d) => d.status !== "corrected" && (!pred || pred(d)))
    .map((x) => x.doc);
}

export const rate = (part: number, whole: number): number =>
  whole ? Math.round((part / whole) * 100) : 0;

/** Next `n` week-start keys after the current week, oldest first, for forecasts. */
export function nextWeeks(nowMs: number, n: number): string[] {
  const start = weekStart(nowMs);
  return Array.from({ length: n }, (_, i) => addDays(start, (i + 1) * 7));
}
