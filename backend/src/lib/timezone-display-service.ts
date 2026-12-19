// A34 CAL016 — time-zone-aware event display: a user's own zone and week start; every calendar response carries each event's local date, time and UTC offset in that zone (default: the institution's Africa/Nairobi), so a learner abroad sees correct times.
import { prisma } from "./prisma.js";
import { formatLocal, prefProblem } from "./a34-cal-rules.js";
import { INSTITUTION_TZ } from "./calendar-agenda.js";
import { audit, fail } from "./a34-kit.js";

export async function getCalendarPref(userId: string) {
  const p = await prisma.userCalendarPref.findUnique({ where: { userId } });
  return {
    timezone: p?.timezone ?? INSTITUTION_TZ,
    weekStartsOn: p?.weekStartsOn ?? 1,
    isDefault: !p,
  };
}
export async function saveCalendarPref(
  userId: string,
  patch: { timezone?: string; weekStartsOn?: number },
) {
  const bad = prefProblem(patch);
  if (bad) fail(400, bad);
  const cur = await getCalendarPref(userId);
  await prisma.userCalendarPref.upsert({
    where: { userId },
    create: {
      userId,
      timezone: patch.timezone ?? cur.timezone,
      weekStartsOn: patch.weekStartsOn ?? cur.weekStartsOn,
    },
    update: {
      ...(patch.timezone ? { timezone: patch.timezone } : {}),
      ...(patch.weekStartsOn !== undefined ? { weekStartsOn: patch.weekStartsOn } : {}),
    },
  });
  await audit(userId, "CALENDAR_PREF_SAVED", "UserCalendarPref", userId, patch);
  return getCalendarPref(userId);
}
/** Adds `local` (date, time, offset, ISO with offset) for start and end, in the viewer's zone. */
export function localise<T extends { startsAt: Date; endsAt: Date | null; allDay?: boolean }>(
  events: T[],
  tz: string,
) {
  return events.map((e) => ({
    ...e,
    local: { start: formatLocal(e.startsAt, tz), end: e.endsAt ? formatLocal(e.endsAt, tz) : null },
  }));
}
export const zoneNote = (tz: string) =>
  tz === INSTITUTION_TZ
    ? null
    : `Times are shown in ${tz}; the institution runs on ${INSTITUTION_TZ}.`;
