// LMS006 — pure helpers shared by the student, trainer and admin calendar views.
export type CalEvent = {
  id: string;
  title: string;
  type: string;
  startDate: string;
  endDate: string;
  description?: string | null;
};

/** "upcoming" = starts later; "current" = in progress today; "past" = already ended. Compared by calendar day so an
 *  event ending today still counts as current. */
export function eventPhase(e: CalEvent, now: Date = new Date()): "upcoming" | "current" | "past" {
  // Event dates come from <input type="date"> and are stored as UTC midnight, so they are calendar dates, not
  // instants: read them in UTC, and compare with the viewer's local calendar day.
  const eventDay = (iso: string) => {
    const d = new Date(iso);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  };
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  if (eventDay(e.endDate) < today) return "past";
  if (eventDay(e.startDate) > today) return "upcoming";
  return "current";
}

export function splitEvents(events: CalEvent[], now: Date = new Date()) {
  const by = (a: CalEvent, b: CalEvent) =>
    new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
  const current = events.filter((e) => eventPhase(e, now) === "current").sort(by);
  const upcoming = events.filter((e) => eventPhase(e, now) === "upcoming").sort(by);
  const past = events.filter((e) => eventPhase(e, now) === "past").sort((a, b) => by(b, a));
  return { current, upcoming, past };
}

export const EVENT_TYPE_LABELS: Record<string, string> = {
  term: "Term",
  holiday: "Holiday",
  registration_window: "Registration window",
  exam_period: "Exam period",
  other: "Other",
};

/** Shows a stored event date as the calendar date it was entered (no off-by-one in time zones west of UTC). */
export const formatEventDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { timeZone: "UTC" });
