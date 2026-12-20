import { defineService, ensure } from "../../core/service";
/** Keyset (cursor) pagination: stable under concurrent inserts, O(page) on indexed columns. */
export default defineService<
  { rows: Array<{ id: string; sortKey: string }>; limit?: number; cursor?: string },
  { page: Array<{ id: string; sortKey: string }>; nextCursor: string | null }
>(
  { code: "POE-OPS-004", name: "Paginate portfolio lists and evidence searches", roles: "any" },
  ({ rows, limit = 25, cursor }) => {
    ensure(limit >= 1 && limit <= 100, "limit must be 1..100");
    const sorted = [...rows].sort(
      (a, b) => a.sortKey.localeCompare(b.sortKey) || a.id.localeCompare(b.id),
    );
    let start = 0;
    if (cursor) {
      const [k, id] = JSON.parse(decodeURIComponent(cursor)) as [string, string];
      start = sorted.findIndex((r) => r.sortKey > k || (r.sortKey === k && r.id > id));
      if (start < 0) start = sorted.length;
    }
    const page = sorted.slice(start, start + limit);
    const last = page[page.length - 1];
    return {
      page,
      nextCursor:
        start + limit < sorted.length && last
          ? encodeURIComponent(JSON.stringify([last.sortKey, last.id]))
          : null,
    };
  },
);
