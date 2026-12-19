// B7 QMS-007 observation planner: how often each trainer should be observed and how evenly observers share the work. Pure.
import { DAY } from "./b6-util.js";

/** Days after the last shared observation by which the next one is due, by band of that observation. */
export const CYCLE_DAYS: Record<string, number> = {
  outstanding: 365,
  good: 270,
  requires_improvement: 90,
  inadequate: 45,
};
export const DEFAULT_CYCLE = 270;
export const NEVER_GRACE_DAYS = 60;
export const DUE_SOON_DAYS = 30;

export type Seen = { trainerUserId: string; observedAt: Date; band: string | null; status: string };
export type Plan = {
  trainerUserId: string;
  lastAt: Date | null;
  lastBand: string | null;
  dueBy: Date;
  state: "never" | "overdue" | "due_soon" | "on_track";
  daysLate: number;
  daysLeft: number;
};

export const countsForCycle = (s: string) =>
  s === "shared" || s === "acknowledged" || s === "disputed" || s === "closed";

export function planFor(trainerId: string, seen: Seen[], joinedAt: Date, now: Date): Plan {
  const mine = seen
    .filter((s) => s.trainerUserId === trainerId && countsForCycle(s.status))
    .sort((a, b) => b.observedAt.getTime() - a.observedAt.getTime());
  const last = mine[0] ?? null;
  const cycle = last ? (CYCLE_DAYS[last.band ?? ""] ?? DEFAULT_CYCLE) : NEVER_GRACE_DAYS;
  const base = last ? last.observedAt : joinedAt;
  const dueBy = new Date(base.getTime() + cycle * DAY);
  const left = Math.ceil((dueBy.getTime() - now.getTime()) / DAY);
  const state: Plan["state"] =
    left < 0 ? (last ? "overdue" : "never") : left <= DUE_SOON_DAYS ? "due_soon" : "on_track";
  return {
    trainerUserId: trainerId,
    lastAt: last?.observedAt ?? null,
    lastBand: last?.band ?? null,
    dueBy,
    state: state === "never" && left >= 0 ? "on_track" : state,
    daysLate: left < 0 ? -left : 0,
    daysLeft: left < 0 ? 0 : left,
  };
}

export type Load = { observerId: string; done: number };
/** Observers who did more than 150% of the average count, or none at all, are flagged. */
export function loadSpread(loads: Load[]) {
  const total = loads.reduce((n, l) => n + l.done, 0);
  const avg = loads.length ? total / loads.length : 0;
  return loads.map((l) => ({
    ...l,
    share: total ? Math.round((l.done / total) * 100) : 0,
    flag: l.done === 0 ? "none" : avg > 0 && l.done > avg * 1.5 ? "heavy" : "even",
  }));
}

/** The least busy observer who is not the trainer themselves. */
export function suggestObserver(trainerId: string, loads: Load[]): string | null {
  const pool = loads.filter((l) => l.observerId !== trainerId).sort((a, b) => a.done - b.done);
  return pool[0]?.observerId ?? null;
}

export function summarise(plans: Plan[]) {
  const by = (s: Plan["state"]) => plans.filter((p) => p.state === s).length;
  return {
    total: plans.length,
    never: by("never"),
    overdue: by("overdue"),
    dueSoon: by("due_soon"),
    onTrack: by("on_track"),
  };
}
export const nudgeText = (p: Plan, now: Date) =>
  p.state === "on_track"
    ? ""
    : p.lastAt
      ? `Observation due by ${p.dueBy.toISOString().slice(0, 10)} (${p.state === "overdue" ? `${Math.ceil((now.getTime() - p.dueBy.getTime()) / DAY)} days late` : `${p.daysLeft} days left`}).`
      : `No observation on record; first one due by ${p.dueBy.toISOString().slice(0, 10)}.`;
