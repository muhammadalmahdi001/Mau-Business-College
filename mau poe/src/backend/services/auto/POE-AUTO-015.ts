import { defineService, ensure } from "../../core/service";

/**
 * Business-hours clock for review SLAs. Counts only time inside working windows, skips weekends and listed holidays, and stops
 * the clock while a portfolio is waiting on the learner (pauses). Times are evaluated at a fixed UTC offset (Kenya: +180).
 * Computed with interval arithmetic (exact to the millisecond), not by sampling.
 */
export interface Window {
  startHour: number;
  endHour: number;
}
export interface Pause {
  from: string;
  to?: string;
}
export interface SlaIn {
  startIso: string;
  endIso: string;
  workingWindow?: Window;
  workingDays?: number[];
  holidays?: string[];
  tzOffsetMinutes?: number;
  pauses?: Pause[];
  slaBusinessHours?: number;
}
export interface SlaOut {
  businessHoursElapsed: number;
  businessHoursRemaining: number | null;
  breached: boolean;
  pausedBusinessHours: number;
  deadlineIso: string | null;
}
type Iv = [number, number];
const HOUR = 3_600_000;
const MIN = 60_000;
const DAY = 86_400_000;

/** Working intervals between a and b (UTC ms), one per qualifying local day. */
export function workIntervals(
  a: number,
  b: number,
  off: number,
  win: Window,
  days: number[],
  hol: Set<string>,
): Iv[] {
  const out: Iv[] = [];
  for (
    let dayStart = Math.floor((a + off * MIN) / DAY) * DAY - off * MIN;
    dayStart < b;
    dayStart += DAY
  ) {
    const local = new Date(dayStart + off * MIN);
    if (!days.includes(local.getUTCDay()) || hol.has(local.toISOString().slice(0, 10))) continue;
    const s = Math.max(a, dayStart + win.startHour * HOUR),
      e = Math.min(b, dayStart + win.endHour * HOUR);
    if (e > s) out.push([s, e]);
  }
  return out;
}
/** Removes `cut` ranges from `base` ranges. */
export function subtract(base: Iv[], cut: Iv[]): Iv[] {
  let cur = base;
  for (const [cs, ce] of cut) {
    const next: Iv[] = [];
    for (const [s, e] of cur) {
      if (ce <= s || cs >= e) next.push([s, e]);
      else {
        if (cs > s) next.push([s, cs]);
        if (ce < e) next.push([ce, e]);
      }
    }
    cur = next;
  }
  return cur;
}
const total = (ivs: Iv[]) => ivs.reduce((n, [s, e]) => n + (e - s), 0);

export default defineService<SlaIn, SlaOut>(
  { code: "POE-AUTO-015", name: "Business-hours SLA clock with pauses and holidays", roles: "any" },
  (i) => {
    const win = i.workingWindow ?? { startHour: 8, endHour: 17 };
    const days = i.workingDays ?? [1, 2, 3, 4, 5];
    const off = i.tzOffsetMinutes ?? 180;
    const hol = new Set(i.holidays ?? []);
    ensure(
      win.startHour >= 0 && win.endHour <= 24 && win.startHour < win.endHour,
      "working window must satisfy 0 <= start < end <= 24",
    );
    const a = Date.parse(i.startIso),
      b = Date.parse(i.endIso);
    ensure(Number.isFinite(a) && Number.isFinite(b), "startIso and endIso must be dates");
    ensure(b >= a, "end must not be before start");
    const pauses: Iv[] = (i.pauses ?? [])
      .map((p) => [Date.parse(p.from), p.to ? Date.parse(p.to) : b] as Iv)
      .filter(([f, t]) => Number.isFinite(f) && t > f);
    const all = workIntervals(a, b, off, win, days, hol);
    const counted = subtract(all, pauses);
    const elapsedH = total(counted) / HOUR;
    const pausedH = (total(all) - total(counted)) / HOUR;
    const sla = i.slaBusinessHours;
    let deadline: string | null = null;
    if (sla !== undefined) {
      ensure(sla > 0, "slaBusinessHours must be positive");
      let need = sla * HOUR;
      const horizon = a + 180 * DAY;
      for (const [s, e] of subtract(
        workIntervals(a, horizon, off, win, days, hol),
        pauses.map(([f, t]) => [f, t === b ? horizon : t] as Iv),
      )) {
        if (e - s >= need) {
          deadline = new Date(s + need).toISOString();
          break;
        }
        need -= e - s;
      }
    }
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return {
      businessHoursElapsed: r2(elapsedH),
      businessHoursRemaining: sla === undefined ? null : Math.max(0, r2(sla - elapsedH)),
      breached: sla !== undefined && elapsedH > sla,
      pausedBusinessHours: r2(pausedH),
      deadlineIso: deadline,
    };
  },
);
