import { forbidden } from "../core/service";
import type { Actor } from "../core/types";
import type { PoeApp } from "../runtime/app";
import { DAY_MS } from "../runtime/domain";
import type { Ctx } from "./learner";

/* ------------------------------------------------------------------------------------------------
 * Shared helpers for the dashboard read models (batch F4).
 *
 * Every dashboard number in F4 is derived from stored facts (evidence, decisions, feedback, reviews,
 * placements, appeals ...). These helpers only do the arithmetic that several dashboards need:
 * calendar buckets, streaks, trends and rankings. They never invent data and never read the clock
 * themselves - callers pass `now` so a dashboard is reproducible in tests.
 * ---------------------------------------------------------------------------------------------- */

export type { Ctx };

/** A route module answers the paths it owns and returns `null` for everything else, so `handleBff` can chain them. */
export interface RouteInput {
  c: Ctx;
  method: string;
  /** Path below `/api/poe/v1`, for example `/learner/dashboard`. */
  path: string;
  query: URLSearchParams;
  body: () => Promise<any>;
}
export interface RouteOutput {
  status?: number;
  body: unknown;
}
export type RouteModule = (input: RouteInput) => Promise<RouteOutput | null> | RouteOutput | null;

export const ok = (body: unknown, status = 200): RouteOutput => ({ status, body });

/** Matches `/a/:id/b` style patterns. Returns the captured params or `null`. */
export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split("/").filter(Boolean);
  const b = path.split("/").filter(Boolean);
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(":")) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

/** Calls a route table: `[method, pattern, handler]`. First match wins; unmatched means `null`. */
export type Handler = (args: {
  params: Record<string, string>;
  input: RouteInput;
}) => Promise<unknown> | unknown;
export async function dispatch(
  input: RouteInput,
  table: Array<[string, string, Handler, number?]>,
): Promise<RouteOutput | null> {
  for (const [method, pattern, handler, status] of table) {
    if (method !== input.method) continue;
    const params = matchPath(pattern, input.path);
    if (!params) continue;
    return ok(await handler({ params, input }), status ?? 200);
  }
  return null;
}

/* ------------------------------------------------------------------ dates */

export const isoDay = (d: Date | string | number): string => new Date(d).toISOString().slice(0, 10);
export const startOfDayMs = (d: Date | string | number): number => Date.parse(isoDay(d));
export const addDays = (isoDate: string, n: number): string =>
  isoDay(Date.parse(isoDate) + n * DAY_MS);
export const daysBetween = (fromIso: string, toIso: string): number =>
  Math.round((startOfDayMs(toIso) - startOfDayMs(fromIso)) / DAY_MS);

/** Monday of the week that contains the date, as YYYY-MM-DD. Weeks start on Monday, as they do in Kenyan colleges. */
export function weekStart(d: Date | string | number): string {
  const day = new Date(startOfDayMs(d));
  const dow = (day.getUTCDay() + 6) % 7; // 0 = Monday
  return isoDay(day.getTime() - dow * DAY_MS);
}

/** The last `n` day keys ending at (and including) `end`, oldest first. */
export function lastDays(end: Date | string | number, n: number): string[] {
  const e = startOfDayMs(end);
  return Array.from({ length: n }, (_, i) => isoDay(e - (n - 1 - i) * DAY_MS));
}

/** The last `n` week-start keys ending with the week of `end`, oldest first. */
export function lastWeeks(end: Date | string | number, n: number): string[] {
  const w = Date.parse(weekStart(end));
  return Array.from({ length: n }, (_, i) => isoDay(w - (n - 1 - i) * 7 * DAY_MS));
}

/* ------------------------------------------------------------------ counting */

/** Counts events per day key. Events outside `days` are ignored. */
export function countByDay(
  timestamps: Array<string | undefined | null>,
  days: string[],
): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(days.map((d) => [d, 0]));
  for (const t of timestamps) {
    if (!t) continue;
    const k = isoDay(t);
    if (k in out) out[k]++;
  }
  return out;
}

export function countByWeek(
  timestamps: Array<string | undefined | null>,
  weeks: string[],
): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(weeks.map((w) => [w, 0]));
  for (const t of timestamps) {
    if (!t) continue;
    const k = weekStart(t);
    if (k in out) out[k]++;
  }
  return out;
}

/** Streak of consecutive active days ending today (or yesterday, so a streak is not lost before the learner has had a chance today). */
export function streak(
  activeDays: Iterable<string>,
  today: string,
): { current: number; longest: number; lastActiveOn: string | null } {
  const set = new Set(activeDays);
  const sorted = [...set].sort();
  let longest = 0;
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev && daysBetween(prev, d) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = d;
  }
  let cursor = set.has(today) ? today : addDays(today, -1);
  let current = 0;
  while (set.has(cursor)) {
    current++;
    cursor = addDays(cursor, -1);
  }
  return { current, longest, lastActiveOn: sorted.length ? sorted[sorted.length - 1] : null };
}

/* ------------------------------------------------------------------ arithmetic */

export const pct = (part: number, whole: number): number =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;
export const sum = (xs: number[]): number => xs.reduce((n, x) => n + x, 0);
export const avg = (xs: number[]): number | null => (xs.length ? sum(xs) / xs.length : null);
export const round1 = (n: number): number => Math.round(n * 10) / 10;

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Linear-interpolated percentile (0-100). */
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const idx = (Math.min(100, Math.max(0, p)) / 100) * (s.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  return s[lo] + (s[hi] - s[lo]) * (idx - lo);
}

/** Change between two periods. `direction` says whether more is good, so the interface can colour it without guessing. */
export interface Delta {
  current: number;
  previous: number;
  change: number;
  changePct: number | null;
  direction: "up" | "down" | "flat";
}
export function delta(current: number, previous: number): Delta {
  const change = current - previous;
  return {
    current,
    previous,
    change,
    changePct: previous ? Math.round((change / previous) * 100) : null,
    direction: change > 0 ? "up" : change < 0 ? "down" : "flat",
  };
}

export function groupBy<T, K extends string>(xs: T[], key: (x: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>;
  for (const x of xs) (out[key(x)] ??= []).push(x);
  return out;
}

export function topN<T>(xs: T[], n: number, score: (x: T) => number): T[] {
  return [...xs].sort((a, b) => score(b) - score(a)).slice(0, n);
}

/** A series for a sparkline: one number per bucket, oldest first, with the bucket label kept so the table alternative can be read aloud. */
export interface Series {
  label: string;
  points: Array<{ x: string; y: number }>;
}
export function seriesFrom(label: string, keys: string[], counts: Record<string, number>): Series {
  return { label, points: keys.map((k) => ({ x: k, y: counts[k] ?? 0 })) };
}

/* ------------------------------------------------------------------ people */

export const clock = (c: Ctx): Date => c.app.rt.clock();
export const clockMs = (c: Ctx): number => c.app.rt.clock().getTime();

export function isStaffActor(actor: Actor): boolean {
  return !actor.roles.every((r) => r === "student");
}

export function requireRole(c: Ctx, ...roles: string[]): void {
  if (!c.actor.roles.some((r) => roles.includes(r)))
    throw forbidden("this screen is for another role");
}

/** Reads a document list once and returns plain docs (the store wraps each in a version envelope). */
export function docs<T>(
  app: PoeApp,
  collection: string,
  pred?: (d: T, id: string) => boolean,
): T[] {
  return app.store.list<T>(collection, pred).map((x) => x.doc);
}

/** Clamp helper used by the paging and limit query parameters. */
export const clampInt = (raw: string | null, def: number, min: number, max: number): number => {
  const n = raw === null ? def : Math.floor(Number(raw));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
