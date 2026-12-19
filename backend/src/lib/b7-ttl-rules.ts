// B7 TVC-034 timetable load: weekly hours per trainer, room use and long unbroken teaching runs in one version. Pure.
export type Slot = {
  courseId: string;
  trainerId: string | null;
  room: string;
  day: number;
  startMin: number;
  endMin: number;
  cohort: string;
};

export const MAX_WEEK_HOURS = 24;
export const MAX_RUN_MIN = 240;
export const DAY_OPEN = 8 * 60;
export const DAY_CLOSE = 18 * 60;
export const mins = (s: Slot) => s.endMin - s.startMin;

export function trainerLoads(slots: Slot[]) {
  const m = new Map<string, Slot[]>();
  for (const s of slots) if (s.trainerId) m.set(s.trainerId, [...(m.get(s.trainerId) ?? []), s]);
  return [...m.entries()].map(([trainerId, ss]) => {
    const total = ss.reduce((n, s) => n + mins(s), 0);
    const days = new Set(ss.map((s) => s.day)).size;
    return {
      trainerId,
      hours: Math.round((total / 60) * 10) / 10,
      days,
      sessions: ss.length,
      over: total / 60 > MAX_WEEK_HOURS,
      longestRunMin: longestRun(ss),
    };
  });
}
/** Longest stretch of teaching where gaps between slots are 15 minutes or less. */
export function longestRun(ss: Slot[]) {
  let best = 0;
  for (const d of new Set(ss.map((s) => s.day))) {
    const day = ss.filter((s) => s.day === d).sort((a, b) => a.startMin - b.startMin);
    let start = day[0].startMin;
    let end = day[0].endMin;
    for (const s of day.slice(1)) {
      if (s.startMin - end <= 15) end = Math.max(end, s.endMin);
      else {
        best = Math.max(best, end - start);
        start = s.startMin;
        end = s.endMin;
      }
    }
    best = Math.max(best, end - start);
  }
  return best;
}
export function roomUse(slots: Slot[]) {
  const open = (DAY_CLOSE - DAY_OPEN) * 5;
  const m = new Map<string, number>();
  for (const s of slots) m.set(s.room, (m.get(s.room) ?? 0) + mins(s));
  return [...m.entries()]
    .map(([room, used]) => ({
      room,
      hours: Math.round((used / 60) * 10) / 10,
      percent: Math.min(100, Math.round((used / open) * 100)),
    }))
    .sort((a, b) => b.percent - a.percent);
}
export const outsideHours = (slots: Slot[]) =>
  slots.filter((s) => s.startMin < DAY_OPEN || s.endMin > DAY_CLOSE);
export const unstaffed = (slots: Slot[]) => slots.filter((s) => !s.trainerId);
/** Learners with a day of 3+ sessions and a gap over 90 minutes between two of them. */
export function cohortGaps(slots: Slot[]) {
  const out: { cohort: string; day: number; gapMin: number }[] = [];
  const keys = new Set(slots.map((s) => `${s.cohort}|${s.day}`));
  for (const k of keys) {
    const [cohort, d] = k.split("|");
    const ss = slots
      .filter((s) => s.cohort === cohort && s.day === Number(d))
      .sort((a, b) => a.startMin - b.startMin);
    if (ss.length < 3) continue;
    for (let i = 1; i < ss.length; i++) {
      const gap = ss[i].startMin - ss[i - 1].endMin;
      if (gap > 90) out.push({ cohort, day: Number(d), gapMin: gap });
    }
  }
  return out;
}
