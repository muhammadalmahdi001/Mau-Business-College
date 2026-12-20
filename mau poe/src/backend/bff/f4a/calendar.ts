import { addDays, isoDay, type Ctx } from "../dash-kit";
import { deadlines } from "./coverage";
import { buildEvents, loadWorld } from "./events";

/* ------------------------------------------------------------------------------------------------
 * Month calendar: what is due (ahead) and what happened (behind), for one month at a time.
 * ---------------------------------------------------------------------------------------------- */

export type MarkKind =
  | "portfolio_due"
  | "task_due"
  | "review_due"
  | "evidence_added"
  | "feedback_given"
  | "decision_recorded"
  | "portfolio_state";

export interface CalendarMark {
  id: string;
  day: string;
  kind: MarkKind;
  /** 'due' items are things to do; 'done' items already happened. */
  type: "due" | "done";
  params: Record<string, unknown>;
  route: string | null;
  overdue?: boolean;
}

const DONE_KINDS: MarkKind[] = [
  "evidence_added",
  "feedback_given",
  "decision_recorded",
  "portfolio_state",
];

function parseMonth(raw: string | null, today: string): string {
  if (raw && /^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return raw;
  return today.slice(0, 7);
}

function monthBounds(month: string) {
  const first = `${month}-01`;
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1));
  const last = isoDay(next.getTime() - 86_400_000);
  return {
    first,
    last,
    prev: isoDay(Date.parse(first) - 86_400_000).slice(0, 7),
    next: isoDay(next).slice(0, 7),
  };
}

export function calendar(c: Ctx, query: URLSearchParams) {
  const w = loadWorld(c);
  const month = parseMonth(query.get("month"), w.today);
  const b = monthBounds(month);
  const marks: CalendarMark[] = [];

  for (const d of deadlines(w)) {
    if (d.day < b.first || d.day > b.last) continue;
    marks.push({
      id: `due:${d.id}`,
      day: d.day,
      kind: d.kind,
      type: "due",
      params: d.params,
      route: d.route,
      overdue: d.overdue,
    });
  }
  for (const e of buildEvents(w)) {
    if (!(DONE_KINDS as string[]).includes(e.kind)) continue;
    if (e.day < b.first || e.day > b.last) continue;
    marks.push({
      id: `done:${e.id}`,
      day: e.day,
      kind: e.kind as MarkKind,
      type: "done",
      params: e.params,
      route: e.route,
    });
  }
  marks.sort(
    (a, z) => a.day.localeCompare(z.day) || Number(z.type === "due") - Number(a.type === "due"),
  );

  const upcoming = deadlines(w)
    .filter((d) => d.day >= w.today && d.day <= addDays(w.today, 30))
    .map((d) => ({
      id: d.id,
      day: d.day,
      kind: d.kind,
      params: d.params,
      daysLeft: d.daysLeft,
      route: d.route,
    }));

  return {
    today: w.today,
    month,
    prevMonth: b.prev,
    nextMonth: b.next,
    marks,
    counts: {
      due: marks.filter((m) => m.type === "due").length,
      done: marks.filter((m) => m.type === "done").length,
      overdue: marks.filter((m) => m.overdue).length,
    },
    upcoming,
    busiestDay: busiest(marks),
  };
}

function busiest(marks: CalendarMark[]): { day: string; count: number } | null {
  const by = new Map<string, number>();
  for (const m of marks) by.set(m.day, (by.get(m.day) ?? 0) + 1);
  let best: { day: string; count: number } | null = null;
  for (const [day, count] of by) if (!best || count > best.count) best = { day, count };
  return best;
}
