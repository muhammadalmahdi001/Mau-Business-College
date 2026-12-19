// B2 HRM-013 — staff leave. Entitlements follow the usual Kenyan statutory minimums; HR can change this table. Pure.
export const LEAVE_TYPES: Record<
  string,
  { label: string; days: number | null; needsCover: boolean }
> = {
  annual: { label: "Annual leave", days: 21, needsCover: true },
  sick: { label: "Sick leave", days: 14, needsCover: false },
  maternity: { label: "Maternity leave", days: 90, needsCover: true },
  paternity: { label: "Paternity leave", days: 14, needsCover: true },
  compassionate: { label: "Compassionate leave", days: 5, needsCover: false },
  study: { label: "Study leave", days: 10, needsCover: true },
  unpaid: { label: "Unpaid leave", days: null, needsCover: true },
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Working days (Mon-Fri) between two dates inclusive, skipping the given public holidays. Maternity counts calendar days. */
export function countDays(start: Date, end: Date, holidays: Date[], calendar = false): number {
  const hs = new Set(holidays.map(ymd));
  let n = 0;
  for (
    let t = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
    t <= Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
    t += 86_400_000
  ) {
    const d = new Date(t);
    const dow = d.getUTCDay();
    if (calendar || (dow !== 0 && dow !== 6 && !hs.has(ymd(d)))) n += 1;
  }
  return n;
}

export const isCalendarLeave = (type: string) => type === "maternity";

export type Used = { leaveType: string; days: number; status: string; startDate: Date };
export function balance(type: string, used: Used[], year: number) {
  const spec = LEAVE_TYPES[type];
  const taken = used
    .filter(
      (u) =>
        u.leaveType === type && u.status === "approved" && u.startDate.getUTCFullYear() === year,
    )
    .reduce((a, u) => a + u.days, 0);
  const pending = used
    .filter(
      (u) =>
        u.leaveType === type && u.status === "pending" && u.startDate.getUTCFullYear() === year,
    )
    .reduce((a, u) => a + u.days, 0);
  const entitled = spec?.days ?? null;
  return {
    type,
    label: spec?.label ?? type,
    entitled,
    taken,
    pending,
    remaining: entitled === null ? null : entitled - taken - pending,
  };
}

export function requestProblem(i: {
  type: string;
  start: Date;
  end: Date;
  days: number;
  remaining: number | null;
  reason: string;
  overlaps: boolean;
  now: Date;
  coverUserId?: string | null;
  selfId: string;
}): string | null {
  const spec = LEAVE_TYPES[i.type];
  if (!spec) return "Choose a type of leave.";
  if (i.end.getTime() < i.start.getTime()) return "The last day cannot be before the first day.";
  if (i.days < 1) return "That period has no working days.";
  if (
    i.type !== "sick" &&
    i.type !== "compassionate" &&
    i.start.getTime() < Date.UTC(i.now.getUTCFullYear(), i.now.getUTCMonth(), i.now.getUTCDate())
  )
    return "Leave cannot start in the past. For sick leave, record it as sick.";
  if (i.overlaps) return "You already have leave that overlaps these dates.";
  if (i.remaining !== null && i.days > i.remaining)
    return `You only have ${i.remaining} day${i.remaining === 1 ? "" : "s"} of ${spec.label.toLowerCase()} left.`;
  if (i.type === "unpaid" && i.reason.trim().length < 10)
    return "Explain why you need unpaid leave.";
  if (i.coverUserId && i.coverUserId === i.selfId) return "You cannot cover for yourself.";
  return null;
}

export function decisionProblem(i: {
  status: string;
  approve: boolean;
  note?: string;
  deciderId: string;
  requesterId: string;
}): string | null {
  if (i.status !== "pending") return `This request is already ${i.status}.`;
  if (i.deciderId === i.requesterId)
    return "You cannot decide your own leave. Ask another approver.";
  if (!i.approve && (i.note ?? "").trim().length < 5)
    return "Tell the applicant why leave was not approved.";
  return null;
}

export function cancelProblem(status: string, startDate: Date, now: Date): string | null {
  if (status === "cancelled" || status === "rejected") return `This request is already ${status}.`;
  if (status === "approved" && startDate.getTime() <= now.getTime())
    return "Leave that has started can only be changed by HR.";
  return null;
}

/** Who is away on a given day (for the team calendar). */
export const awayOn = <T extends { startDate: Date; endDate: Date; status: string }>(
  rows: T[],
  day: Date,
) =>
  rows.filter(
    (r) =>
      r.status === "approved" &&
      r.startDate.getTime() <= day.getTime() &&
      r.endDate.getTime() >= day.getTime(),
  );
