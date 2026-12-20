// B9-084: each table’s share of the serialised store, with row counts and mean row size.
import { rpt, round } from '../../../lib/b9.js';
export default rpt({
  id: 'table-memory-share',
  code: 'B9-084',
  group: 'ops9',
  order: 2084,
  who: ['admin'],
  path: '/api/v1/b9/ops/table-share',
  name: 'Table memory share: which tables make up the data file',
  summary:
    'The whole store is kept in memory and rewritten on every save, so its size matters. Each table’s serialised size, share of the total, row count and mean row bytes are shown, largest first. Retention work should start at the top of this list.',
  cols: [
    { key: 'table', label: 'Table' },
    { key: 'rows', label: 'Rows' },
    { key: 'kb', label: 'KB' },
    { key: 'sharePct', label: 'Share (%)' },
    { key: 'meanBytes', label: 'Mean row (bytes)' },
  ],
  run(ctx) {
    const l = [];
    let tot = 0;
    for (const [n, t] of Object.entries(ctx.db.tables)) {
      const b = JSON.stringify(t.all()).length;
      tot += b;
      l.push({ n, c: t.count(), b });
    }
    const rows = l
      .map(x => ({
        table: x.n,
        rows: x.c,
        kb: round(x.b / 1024, 1),
        sharePct: round((100 * x.b) / (tot || 1), 1),
        meanBytes: x.c ? Math.round(x.b / x.c) : 0,
      }))
      .sort((a, b) => b.kb - a.kb);
    return {
      rows,
      totalKb: round(tot / 1024, 1),
      summary: `${rows.length} table(s), ${round(tot / 1024, 1)} KB.`,
    };
  },
});
