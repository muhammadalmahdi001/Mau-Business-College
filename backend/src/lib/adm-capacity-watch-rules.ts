// B3 ADS-015 — pure rules for capacity alert levels and waitlist suggestions.
export type Thresholds = { warnPct: number; criticalPct: number; declineBufferPct: number };
export const DEFAULT_THRESHOLDS: Thresholds = {
  warnPct: 85,
  criticalPct: 100,
  declineBufferPct: 0,
};
export type Level = "ok" | "warn" | "critical";

export function thresholdProblem(t: Thresholds): string | null {
  if (!Number.isInteger(t.warnPct) || t.warnPct < 50 || t.warnPct > 150)
    return "The warning level must be between 50% and 150%.";
  if (!Number.isInteger(t.criticalPct) || t.criticalPct < t.warnPct)
    return "The critical level cannot be lower than the warning level.";
  if (t.criticalPct > 200) return "The critical level cannot exceed 200%.";
  if (!Number.isInteger(t.declineBufferPct) || t.declineBufferPct < 0 || t.declineBufferPct > 50)
    return "The decline buffer must be between 0% and 50%.";
  return null;
}

export const utilisation = (committed: number, capacity: number) =>
  capacity <= 0 ? (committed > 0 ? 999 : 0) : Math.round((committed / capacity) * 100);
export const levelFor = (used: number, t: Thresholds): Level =>
  used >= t.criticalPct ? "critical" : used >= t.warnPct ? "warn" : "ok";

/** Offers expected to be declined or to lapse free seats earlier than the raw count shows. */
export function effectiveCommitted(committed: number, t: Thresholds): number {
  return Math.max(0, Math.round(committed * (1 - t.declineBufferPct / 100)));
}

/** How many waitlisted people could be offered a seat now without breaking the critical level. */
export function seatsForWaitlist(capacity: number, committed: number, t: Thresholds): number {
  const ceiling = Math.floor((capacity * t.criticalPct) / 100);
  return Math.max(0, ceiling - effectiveCommitted(committed, t));
}

export type AlertAction = "raise" | "escalate" | "keep" | "resolve" | "none";
/** Compare the open alert (if any) with the current level. */
export function alertAction(open: Level | null, now: Level): AlertAction {
  if (now === "ok") return open ? "resolve" : "none";
  if (!open) return "raise";
  if (open === "warn" && now === "critical") return "escalate";
  return "keep";
}
export const LEVEL_TEXT: Record<Level, string> = {
  ok: "Seats available",
  warn: "Nearly full",
  critical: "Full or over capacity",
};
