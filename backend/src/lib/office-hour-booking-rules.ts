// A24 (LIVE026, LIVE027, CAL009, SUP032) — booking a consultation inside a published office-hour slot. Pure functions.
// Slot times are wall-clock times at the institution (Kenya, UTC+3, no daylight saving), stored as "HH:MM" with a weekday.
export const INSTITUTION_UTC_OFFSET_MINUTES = 180;
export const CONSULTATION_MINUTES = 20;
export const MIN_LEAD_MINUTES = 60;
export const MAX_DAYS_AHEAD = 14;
export const MAX_ACTIVE_PER_TRAINER = 2;
export const TOPIC_MAX = 300;
export const STUDENT_CANCEL_CUTOFF_MINUTES = 60;

export type Slot = {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  active: boolean;
};

const mins = (hhmm: string): number | null => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!m) return null;
  const h = Number(m[1]),
    n = Number(m[2]);
  return h < 24 && n < 60 ? h * 60 + n : null;
};

/** The institution's calendar day for an instant: weekday and UTC midnight of that local day. */
function localDay(at: Date) {
  const shifted = new Date(at.getTime() + INSTITUTION_UTC_OFFSET_MINUTES * 60_000);
  return {
    dayOfWeek: shifted.getUTCDay(),
    midnightUtc:
      Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) -
      INSTITUTION_UTC_OFFSET_MINUTES * 60_000,
  };
}

/** Every start time (UTC instants) a slot offers on the local day that contains `dayAnchor`. */
export function startsOnDay(slot: Slot, dayAnchor: Date): Date[] {
  const a = mins(slot.startTime),
    b = mins(slot.endTime);
  const { dayOfWeek, midnightUtc } = localDay(dayAnchor);
  if (!slot.active || a === null || b === null || b <= a || slot.dayOfWeek !== dayOfWeek) return [];
  const out: Date[] = [];
  for (let m = a; m + CONSULTATION_MINUTES <= b; m += CONSULTATION_MINUTES)
    out.push(new Date(midnightUtc + m * 60_000));
  return out;
}

/** Open start times over the booking window, minus the ones already taken. */
export function openStarts(
  slots: Slot[],
  now: Date,
  takenStarts: Date[],
): { slotId: string; startsAt: Date }[] {
  const taken = new Set(takenStarts.map((d) => d.getTime()));
  const earliest = now.getTime() + MIN_LEAD_MINUTES * 60_000;
  const out: { slotId: string; startsAt: Date }[] = [];
  for (let d = 0; d <= MAX_DAYS_AHEAD; d++) {
    const anchor = new Date(now.getTime() + d * 86_400_000);
    for (const slot of slots)
      for (const s of startsOnDay(slot, anchor)) {
        if (
          s.getTime() >= earliest &&
          s.getTime() <= now.getTime() + MAX_DAYS_AHEAD * 86_400_000 &&
          !taken.has(s.getTime())
        )
          out.push({ slotId: slot.id, startsAt: s });
      }
  }
  return out.sort((x, y) => x.startsAt.getTime() - y.startsAt.getTime());
}

export function bookingProblem(o: {
  slot: Slot | null;
  startsAt: Date;
  now: Date;
  takenStarts: Date[];
  studentActiveWithTrainer: number;
  topic: string;
  trainerIsStudentsTrainer: boolean;
}): string | null {
  if (!o.trainerIsStudentsTrainer)
    return "You can only book trainers who teach one of your courses.";
  if (!o.slot || !o.slot.active) return "That office-hour slot is no longer published.";
  if (Number.isNaN(o.startsAt.getTime())) return "Choose a time.";
  if (!(o.topic ?? "").trim()) return "Say briefly what you want to discuss.";
  if (o.topic.length > TOPIC_MAX) return `Keep the topic under ${TOPIC_MAX} characters.`;
  if (!startsOnDay(o.slot, o.startsAt).some((s) => s.getTime() === o.startsAt.getTime()))
    return "That time is not offered in this slot.";
  if (o.startsAt.getTime() < o.now.getTime() + MIN_LEAD_MINUTES * 60_000)
    return `Book at least ${MIN_LEAD_MINUTES} minutes ahead.`;
  if (o.startsAt.getTime() > o.now.getTime() + MAX_DAYS_AHEAD * 86_400_000)
    return `You can book up to ${MAX_DAYS_AHEAD} days ahead.`;
  if (o.takenStarts.some((t) => t.getTime() === o.startsAt.getTime()))
    return "Someone else just booked that time. Pick another.";
  if (o.studentActiveWithTrainer >= MAX_ACTIVE_PER_TRAINER)
    return `You already have ${MAX_ACTIVE_PER_TRAINER} upcoming bookings with this trainer.`;
  return null;
}

export function cancelProblem(o: {
  status: string;
  startsAt: Date;
  now: Date;
  by: "student" | "trainer";
}): string | null {
  if (o.status !== "booked") return `This booking is already ${o.status.replace("_", " ")}.`;
  if (o.startsAt.getTime() <= o.now.getTime()) return "This consultation has already started.";
  if (
    o.by === "student" &&
    o.startsAt.getTime() - o.now.getTime() < STUDENT_CANCEL_CUTOFF_MINUTES * 60_000
  )
    return `Cancel at least ${STUDENT_CANCEL_CUTOFF_MINUTES} minutes before the start, or message the trainer.`;
  return null;
}

export function outcomeProblem(o: {
  status: string;
  to: string;
  startsAt: Date;
  now: Date;
}): string | null {
  if (o.to !== "completed" && o.to !== "no_show") return "Choose completed or no-show.";
  if (o.status !== "booked") return `This booking is already ${o.status.replace("_", " ")}.`;
  if (o.startsAt.getTime() > o.now.getTime())
    return "You can record the outcome once the consultation has started.";
  return null;
}
