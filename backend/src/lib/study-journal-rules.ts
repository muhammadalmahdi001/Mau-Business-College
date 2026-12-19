// A9 (STU018) — pure journal rules (no dependencies): limits, search filter, cap.
export const JOURNAL_MAX_ENTRIES = 500;
export const JOURNAL_TITLE_MAX = 160;
export const JOURNAL_CONTENT_MAX = 20000;

type Entry = { title: string; content: string; unitId: string | null; createdAt: Date };

/** Case-insensitive match on title or content; optional unit filter; newest first. */
export function filterJournal<T extends Entry>(entries: T[], q?: string, unitId?: string): T[] {
  const needle = (q ?? "").trim().toLowerCase();
  return entries
    .filter(
      (e) =>
        (!unitId || e.unitId === unitId) &&
        (!needle ||
          e.title.toLowerCase().includes(needle) ||
          e.content.toLowerCase().includes(needle)),
    )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export function journalFull(count: number): boolean {
  return count >= JOURNAL_MAX_ENTRIES;
}
