// B3 BRD-020 — reading the board access log: who opened, who downloaded, who has not looked. Pure.
export type Access = { userId: string; action: string; itemId: string | null; at: Date };
export type Reader = {
  userId: string;
  views: number;
  downloads: number;
  lastAt: Date | null;
  documents: number;
};

export function perReader(rows: Access[]): Reader[] {
  const by = new Map<string, Access[]>();
  for (const r of rows) by.set(r.userId, [...(by.get(r.userId) ?? []), r]);
  return [...by.entries()]
    .map(([userId, list]) => ({
      userId,
      views: list.filter((x) => x.action === "view").length,
      downloads: list.filter((x) => x.action === "download").length,
      lastAt: list.reduce<Date | null>((m, x) => (!m || x.at > m ? x.at : m), null),
      documents: new Set(
        list.filter((x) => x.action === "download" && x.itemId).map((x) => x.itemId),
      ).size,
    }))
    .sort((a, b) => b.downloads - a.downloads || b.views - a.views);
}

/** Members who have not opened the pack, given the people expected to read it. */
export function notOpened(expected: string[], rows: Access[]): string[] {
  const seen = new Set(
    rows.filter((r) => r.action === "view" || r.action === "download").map((r) => r.userId),
  );
  return expected.filter((id) => !seen.has(id));
}

export function coverage(expected: number, opened: number): number {
  return expected === 0 ? 100 : Math.round((opened / expected) * 100);
}

/** Documents nobody has downloaded, so the secretary can follow up on the ones that matter. */
export function untouchedItems(itemIds: string[], rows: Access[]): string[] {
  const touched = new Set(
    rows.filter((r) => r.action === "download" && r.itemId).map((r) => r.itemId as string),
  );
  return itemIds.filter((i) => !touched.has(i));
}
