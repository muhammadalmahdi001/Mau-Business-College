// B8-100: row counts of every table stored daily; tables that grew sharply in a week are flagged.
import { watched, b8t, lp, round } from '../../../lib/b8.js';
export const growth = (old, cur, minRows = 100, minPct = 50) =>
  Object.entries(cur)
    .map(([t, n]) => {
      const o = old[t] ?? 0,
        d = n - o;
      return { table: t, before: o, now: n, added: d, pct: o ? round((100 * d) / o, 1) : null };
    })
    .filter(x => x.added >= minRows && (x.pct === null || x.pct >= minPct))
    .sort((a, b) => b.added - a.added);
export default watched({
  id: 'table-growth-watcher',
  code: 'B8-100',
  group: 'ops8',
  order: 1702,
  everyMs: 3600000,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/ops/table-growth',
  alert: 'ops.table_growth',
  name: 'Table growth watcher: tables whose row count jumped over the last week',
  summary:
    'A daily snapshot of the row count of every table is kept for 40 days. The newest snapshot is compared with the one nearest 7 days earlier (or the oldest available): tables that gained at least 100 rows and grew by at least 50% (or were empty before) are listed. Unlike the store statistics page this shows change over time, so runaway writers show up early.',
  fields: [{ name: 'minRows', label: 'At least rows added', type: 'number', default: 100, optional: true }],
  cols: [
    { key: 'table', label: 'Table' },
    { key: 'before', label: 'Before' },
    { key: 'now', label: 'Now' },
    { key: 'added', label: 'Added' },
    { key: 'pct', label: 'Growth %' },
  ],
  run(ctx, r) {
    const S = b8t(ctx)('table_counts'),
      day = lp(Date.now()).key;
    const counts = () =>
      Object.fromEntries(
        [...new Set([...Object.keys(ctx.db.raw || {}), ...Object.keys(ctx.db.tables || {})])]
          .filter(n => !n.startsWith('b8_table_counts'))
          .map(n => [n, ctx.db.t(n).count()]),
      );
    if (r.system && !S.find(x => x.day === day)) {
      S.insert({ day, counts: counts() });
      for (const x of S.all()
        .sort((a, b) => (a.day < b.day ? -1 : 1))
        .slice(0, -40))
        S.remove(x.id);
    }
    const snaps = S.all().sort((a, b) => (a.day < b.day ? -1 : 1));
    const cur = snaps.length ? snaps[snaps.length - 1].counts : counts();
    const target = Date.parse(day + 'T00:00:00Z') - 7 * 86400000;
    const base =
      snaps.length > 1
        ? snaps
            .slice(0, -1)
            .reduce((b, x) =>
              Math.abs(Date.parse(x.day + 'T00:00:00Z') - target) <
              Math.abs(Date.parse(b.day + 'T00:00:00Z') - target)
                ? x
                : b,
            )
        : null;
    const rows = base ? growth(base.counts, cur, Math.max(1, Number(r.query.minRows) || 100)) : [];
    return {
      rows,
      snapshots: snaps.length,
      baseline: base?.day || null,
      summary: base
        ? `${rows.length} fast-growing table(s) since ${base.day}.`
        : 'Not enough history yet (needs two daily snapshots).',
    };
  },
});
