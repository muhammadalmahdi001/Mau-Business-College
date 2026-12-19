// A40 CAL/DASH — pure rules for study events, reminders, deadline clusters, source labels, calendar sync and dashboard layouts. `now` is always passed in.
import type { AgendaItem } from "./calendar-agenda.js";

export type Span = { startsAt: Date; endsAt: Date };
export const overlaps = (a: Span, b: Span) =>
  a.startsAt.getTime() < b.endsAt.getTime() && b.startsAt.getTime() < a.endsAt.getTime();
export const conflictsWith = (s: Span, others: (Span & { title: string })[]) =>
  others.filter((o) => overlaps(s, o));

/** CAL007/017: a personal or trainer-scheduled session. */
export const STUDY_KINDS = ["study", "revision"] as const;
export function studyEventProblem(
  e: { title: string; startsAt: Date; endsAt: Date; kind?: string },
  now: Date,
): string | null {
  if (e.title.trim().length < 3 || e.title.length > 120)
    return "Give the session a title of 3 to 120 characters.";
  if (e.kind && !(STUDY_KINDS as readonly string[]).includes(e.kind))
    return "Kind: study or revision.";
  if (
    !(e.startsAt instanceof Date) ||
    !(e.endsAt instanceof Date) ||
    isNaN(e.startsAt.getTime()) ||
    isNaN(e.endsAt.getTime())
  )
    return "Give a start and an end.";
  if (e.endsAt.getTime() <= e.startsAt.getTime()) return "The end must be after the start.";
  if (e.endsAt.getTime() - e.startsAt.getTime() > 8 * 3_600_000)
    return "A session can be at most 8 hours.";
  if (e.startsAt.getTime() < now.getTime() - 3_600_000) return "That start time has passed.";
  if (e.startsAt.getTime() > now.getTime() + 366 * 86_400_000) return "Plan at most a year ahead.";
  return null;
}

/** CAL018: reminders. */
export const REMINDER_CHOICES = [5, 10, 15, 30, 60, 120, 1440];
export const reminderProblem = (m: number | null | undefined): string | null =>
  m == null || REMINDER_CHOICES.includes(m)
    ? null
    : `Remind me: ${REMINDER_CHOICES.join(", ")} minutes before.`;
export const reminderDue = (
  e: { startsAt: Date; reminderMinutes: number | null; remindedAt: Date | null },
  now: Date,
) =>
  e.reminderMinutes != null &&
  !e.remindedAt &&
  e.startsAt.getTime() > now.getTime() &&
  e.startsAt.getTime() - e.reminderMinutes * 60_000 <= now.getTime();
export const reminderText = (title: string, startsAt: Date, tz = "Africa/Nairobi") =>
  `"${title}" starts at ${startsAt.toLocaleString("en-GB", { timeZone: tz, dateStyle: "medium", timeStyle: "short" })}.`;

/** CAL019: three or more deadlines inside 48 hours. */
export type Deadline = { id: string; title: string; startsAt: Date; courseTitle?: string | null };
export function deadlineClusters(
  items: Deadline[],
  windowHours = 48,
  min = 3,
): { from: Date; to: Date; items: Deadline[] }[] {
  const s = [...items].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()),
    out: { from: Date; to: Date; items: Deadline[] }[] = [];
  let i = 0;
  while (i < s.length) {
    let j = i;
    while (
      j + 1 < s.length &&
      s[j + 1].startsAt.getTime() - s[i].startsAt.getTime() <= windowHours * 3_600_000
    )
      j++;
    if (j - i + 1 >= min) {
      out.push({ from: s[i].startsAt, to: s[j].startsAt, items: s.slice(i, j + 1) });
      i = j + 1;
    } else i++;
  }
  return out;
}

/** CAL021: where an event came from. */
export const SOURCE_LABELS: Record<string, { label: string; source: string }> = {
  class: { label: "Timetable class", source: "timetable" },
  live_class: { label: "Live class", source: "live_class" },
  deadline: { label: "Assignment deadline", source: "assignment" },
  exam: { label: "Assessment", source: "assessment" },
  academic: { label: "Academic calendar", source: "institution" },
  study: { label: "My study session", source: "personal" },
  revision: { label: "Revision session", source: "revision" },
};
export const sourceOf = (kind: string) =>
  SOURCE_LABELS[kind] ?? { label: "Other", source: "other" };

/** CAL014: filters. */
export type CalItem = {
  id: string;
  kind: string;
  title: string;
  courseTitle: string | null;
  startsAt: Date;
  endsAt: Date | null;
  allDay: boolean;
  detail: string | null;
  done?: boolean;
};
export type CalFilter = {
  sources?: string[];
  kinds?: string[];
  course?: string;
  hideDone?: boolean;
};
export function filterItems<T extends { kind: string; courseTitle: string | null; done?: boolean }>(
  items: T[],
  f: CalFilter,
): T[] {
  return items.filter(
    (i) =>
      (!f.kinds?.length || f.kinds.includes(i.kind)) &&
      (!f.sources?.length || f.sources.includes(sourceOf(i.kind).source)) &&
      (!f.course || (i.courseTitle ?? "").toLowerCase() === f.course.toLowerCase()) &&
      !(f.hideDone && i.done),
  );
}
export const filterOptions = (items: { kind: string; courseTitle: string | null }[]) => ({
  kinds: [...new Set(items.map((i) => i.kind))].sort(),
  sources: [...new Set(items.map((i) => sourceOf(i.kind).source))].sort(),
  courses: [...new Set(items.map((i) => i.courseTitle).filter((x): x is string => !!x))].sort(),
});

/** CAL022/023: sync monitoring and error handling. */
export const SYNC_PROVIDERS = ["google", "outlook", "ics_feed"];
export const syncBackoffMinutes = (attempt: number) =>
  [5, 15, 60, 240, 720][Math.min(Math.max(attempt, 1), 5) - 1];
export const SYNC_MAX_ATTEMPTS = 5;
const RETRYABLE = new Set(["timeout", "rate_limited", "unavailable", "network"]);
export const syncErrorRetryable = (code: string) => RETRYABLE.has(code);
export const SYNC_ERROR_CODES = [
  "timeout",
  "rate_limited",
  "unavailable",
  "network",
  "auth_expired",
  "bad_event",
  "quota",
  "not_found",
];
export type SyncRunLite = {
  status: string;
  startedAt: Date;
  finishedAt: Date | null;
  itemsSeen: number;
  itemsFailed: number;
  provider: string;
};
export function syncHealth(runs: SyncRunLite[], now: Date, staleHours = 24) {
  const done = runs
      .filter((r) => r.finishedAt)
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime()),
    last = done[0],
    lastOk = done.find((r) => r.status === "ok");
  const seen = done.slice(0, 10).reduce((n, r) => n + r.itemsSeen, 0),
    failed = done.slice(0, 10).reduce((n, r) => n + r.itemsFailed, 0),
    failureRatePct = seen ? Math.round((failed / seen) * 1000) / 10 : 0;
  const staleMs = lastOk ? now.getTime() - (lastOk.finishedAt as Date).getTime() : Infinity,
    stuck = runs.filter(
      (r) => r.status === "running" && now.getTime() - r.startedAt.getTime() > 30 * 60_000,
    ).length;
  const state = !last
    ? "never_run"
    : stuck
      ? "stuck"
      : staleMs > staleHours * 3_600_000
        ? "stale"
        : failureRatePct > 20
          ? "degraded"
          : "healthy";
  return {
    state,
    lastRunAt: last?.startedAt ?? null,
    lastSuccessAt: lastOk?.finishedAt ?? null,
    failureRatePct,
    stuckRuns: stuck,
  };
}
export const syncRunProblem = (r: { provider: string; direction?: string }): string | null =>
  !SYNC_PROVIDERS.includes(r.provider)
    ? `Provider: ${SYNC_PROVIDERS.join(", ")}.`
    : r.direction && !["import", "export", "both"].includes(r.direction)
      ? "Direction: import, export or both."
      : null;

/** DASH028: layouts. */
export const WIDGET_IDS = [
  "agenda",
  "deadlines",
  "progress",
  "grades",
  "announcements",
  "live_class",
  "support",
  "queues",
  "alerts",
  "kpis",
  "recent_activity",
  "quick_links",
];
export type Placement = {
  widget: string;
  col: number;
  row: number;
  w: number;
  h: number;
  hidden?: boolean;
};
export function layoutProblem(layout: Placement[]): string | null {
  if (!Array.isArray(layout) || layout.length === 0) return "Add at least one widget.";
  if (layout.length > 24) return "At most 24 widgets.";
  const seen = new Set<string>();
  for (const p of layout) {
    if (!WIDGET_IDS.includes(p.widget)) return `Unknown widget "${p.widget}".`;
    if (seen.has(p.widget)) return `"${p.widget}" is listed twice.`;
    seen.add(p.widget);
    if (
      ![p.col, p.row, p.w, p.h].every(Number.isInteger) ||
      p.col < 0 ||
      p.col > 11 ||
      p.row < 0 ||
      p.w < 1 ||
      p.h < 1 ||
      p.col + p.w > 12 ||
      p.h > 8
    )
      return `"${p.widget}" does not fit the 12-column grid.`;
  }
  const vis = layout.filter((p) => !p.hidden);
  for (let i = 0; i < vis.length; i++)
    for (let j = i + 1; j < vis.length; j++) {
      const a = vis[i],
        b = vis[j];
      if (a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h)
        return `"${a.widget}" and "${b.widget}" overlap.`;
    }
  return null;
}
/** A person's own layout wins; widgets the role default adds later are appended hidden-free at the bottom. */
export function resolveLayout(
  roleDefault: Placement[] | null,
  mine: Placement[] | null,
): Placement[] {
  if (!mine) return roleDefault ?? [];
  if (!roleDefault) return mine;
  const have = new Set(mine.map((p) => p.widget)),
    bottom = Math.max(0, ...mine.map((p) => p.row + p.h));
  return [
    ...mine,
    ...roleDefault
      .filter((p) => !have.has(p.widget))
      .map((p, i) => ({ ...p, row: bottom + i * p.h })),
  ];
}

/** DASH004-009: a queue entry with its age, so the oldest is shown first. */
export const ageDays = (at: Date, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - at.getTime()) / 86_400_000));
export const oldestFirst = <T extends { at: Date }>(rows: T[], now: Date, limit = 10) =>
  [...rows]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, limit)
    .map((r) => ({ ...r, ageDays: ageDays(r.at, now) }));
export const DASH_ROLES: Record<string, string[]> = {
  "academic-coordinator": [
    "PROGRAMME_COORDINATOR",
    "DEPARTMENT_HEAD",
    "DEPUTY_PRINCIPAL",
    "PRINCIPAL",
    "SUPER_ADMIN",
  ],
  "course-manager": [
    "PROGRAMME_COORDINATOR",
    "DEPARTMENT_HEAD",
    "REGISTRAR",
    "PRINCIPAL",
    "SUPER_ADMIN",
  ],
  "examination-officer": ["EXAMINATION_OFFICER", "REGISTRAR", "PRINCIPAL", "SUPER_ADMIN"],
  assessor: ["TRAINER", "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR", "SUPER_ADMIN"],
  "external-examiner": ["EXTERNAL_EXAMINER", "EXAMINATION_OFFICER", "SUPER_ADMIN"],
  "learning-support": ["COUNSELLOR", "PROGRAMME_COORDINATOR", "REGISTRAR", "SUPER_ADMIN"],
};
export const dashRoles = (name: string) => DASH_ROLES[name] ?? null;
/** DASH011: what the summary may show given the scopes the learner granted. */
export function guardianSummaryShape(scopes: string[]) {
  return {
    attendance: scopes.includes("attendance"),
    grades: scopes.includes("grades"),
    fees: scopes.includes("fees"),
    deadlines: scopes.includes("timetable") || scopes.includes("grades"),
  };
}
