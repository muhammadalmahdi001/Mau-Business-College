// A6b (LIB036) — resource usage analytics. Pure (no database imports).
//
// Gaps closed: bookmarking never wrote a usage event, so the "bookmarks" column was always 0; the report had no time
// window, no totals, no unique-reader count, and resources with no activity were invisible.

export type UsageGroup = {
  resourceId: string;
  action: string;
  _count: { _all: number };
  users?: number;
};
export type UsageRow = {
  resourceId: string;
  title: string;
  views: number;
  bookmarks: number;
  checkouts: number;
  total: number;
};

export function parseWindowDays(raw: unknown, max = 3650): number | null {
  if (typeof raw !== "string" || !/^\d{1,4}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= max ? n : null;
}

export function windowStart(days: number | null, now = new Date()): Date | null {
  return days === null ? null : new Date(now.getTime() - days * 86_400_000);
}

export function aggregateUsage(
  groups: UsageGroup[],
  titles: ReadonlyMap<string, string>,
): UsageRow[] {
  const by = new Map<string, UsageRow>();
  for (const g of groups) {
    const row = by.get(g.resourceId) ?? {
      resourceId: g.resourceId,
      title: titles.get(g.resourceId) ?? "Deleted resource",
      views: 0,
      bookmarks: 0,
      checkouts: 0,
      total: 0,
    };
    const n = g._count._all;
    if (g.action === "view") row.views += n;
    else if (g.action === "bookmark") row.bookmarks += n;
    else if (g.action === "checkout") row.checkouts += n;
    else continue;
    row.total += n;
    by.set(g.resourceId, row);
  }
  return [...by.values()].sort(
    (a, b) => b.total - a.total || b.views - a.views || a.title.localeCompare(b.title),
  );
}

export function usageTotals(rows: UsageRow[], catalogueSize: number, uniqueReaders: number) {
  return {
    views: rows.reduce((s, r) => s + r.views, 0),
    bookmarks: rows.reduce((s, r) => s + r.bookmarks, 0),
    checkouts: rows.reduce((s, r) => s + r.checkouts, 0),
    uniqueReaders,
    resourcesUsed: rows.length,
    resourcesUnused: Math.max(0, catalogueSize - rows.length),
  };
}
