// B2 WFL-008 / WFL-009 — stage deadlines and escalation levels. Pure.
const HOUR = 3_600_000;
export const MAX_ESCALATION_LEVEL = 3;

export function dueAtFor(enteredAt: Date, dueInHours: number | null | undefined): Date | null {
  if (!dueInHours || dueInHours <= 0) return null;
  return new Date(enteredAt.getTime() + dueInHours * HOUR);
}

export function isOverdue(dueAt: Date | null | undefined, now: Date): boolean {
  return !!dueAt && dueAt.getTime() < now.getTime();
}

export function hoursOverdue(dueAt: Date | null | undefined, now: Date): number {
  return dueAt && isOverdue(dueAt, now) ? Math.floor((now.getTime() - dueAt.getTime()) / HOUR) : 0;
}

export function isDueSoon(dueAt: Date | null | undefined, now: Date, withinHours = 24): boolean {
  if (!dueAt || isOverdue(dueAt, now)) return false;
  return dueAt.getTime() - now.getTime() <= withinHours * HOUR;
}

/**
 * Escalation level an instance should have reached by `now`: one level for every full `escalateAfterHours`
 * spent at the stage, capped at MAX_ESCALATION_LEVEL. Returns the NEW level only when it is higher than the current one.
 */
export function escalationLevelDue(
  enteredAt: Date,
  escalateAfterHours: number | null | undefined,
  now: Date,
  currentLevel: number,
): number | null {
  if (!escalateAfterHours || escalateAfterHours <= 0) return null;
  const elapsed = Math.floor((now.getTime() - enteredAt.getTime()) / (escalateAfterHours * HOUR));
  const level = Math.min(Math.max(elapsed, 0), MAX_ESCALATION_LEVEL);
  return level > currentLevel ? level : null;
}

export function describeDue(dueAt: Date | null | undefined, now: Date): string {
  if (!dueAt) return "No deadline";
  if (isOverdue(dueAt, now)) {
    const h = hoursOverdue(dueAt, now);
    return h >= 48 ? `${Math.floor(h / 24)} days overdue` : `${h} hours overdue`;
  }
  const left = Math.ceil((dueAt.getTime() - now.getTime()) / HOUR);
  return left >= 48 ? `Due in ${Math.floor(left / 24)} days` : `Due in ${left} hours`;
}
