// A24 (STU009, ANA041) — a student's own learning history: one newest-first timeline. Pure functions.
// Scores are deliberately NOT part of an event: marks are published through /me/results, which applies the
// grade-visibility rules (held grades, quiz visibility). A timeline must never be a side door around them.
export const HISTORY_KINDS = [
  "lesson",
  "assessment",
  "assignment",
  "badge",
  "microcredential",
  "course_certificate",
] as const;
export type HistoryKind = (typeof HISTORY_KINDS)[number];
export type LearningEvent = { kind: HistoryKind; title: string; detail: string | null; at: Date };

export const HISTORY_DEFAULT_LIMIT = 30;
export const HISTORY_MAX_LIMIT = 100;

export function historyLimit(input: unknown): number {
  const n = Number(input);
  if (!Number.isFinite(n) || n < 1) return HISTORY_DEFAULT_LIMIT;
  return Math.min(Math.floor(n), HISTORY_MAX_LIMIT);
}

export function historyKind(input: unknown): HistoryKind | null {
  return typeof input === "string" && (HISTORY_KINDS as readonly string[]).includes(input)
    ? (input as HistoryKind)
    : null;
}

/** `before` is an ISO timestamp used as the paging cursor; anything unparseable means "from the newest". */
export function historyCursor(input: unknown): Date | null {
  if (typeof input !== "string") return null;
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function buildTimeline(
  events: LearningEvent[],
  o: { kind?: HistoryKind | null; before?: Date | null; limit?: number },
) {
  const limit = o.limit ?? HISTORY_DEFAULT_LIMIT;
  const rows = events
    .filter(
      (e) => (!o.kind || e.kind === o.kind) && (!o.before || e.at.getTime() < o.before.getTime()),
    )
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const page = rows.slice(0, limit);
  const next = rows.length > limit ? page[page.length - 1].at.toISOString() : null;
  return { events: page, nextBefore: next };
}

/** Counts per kind, for the summary strip above the timeline (ANA041). */
export function historyCounts(events: LearningEvent[]): Record<HistoryKind, number> {
  const out = Object.fromEntries(HISTORY_KINDS.map((k) => [k, 0])) as Record<HistoryKind, number>;
  for (const e of events) out[e.kind] += 1;
  return out;
}
