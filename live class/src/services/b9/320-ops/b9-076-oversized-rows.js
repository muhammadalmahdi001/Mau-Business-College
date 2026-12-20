// B9-076: rows in any table whose JSON is larger than a limit (default 50 KB) — usually a runaway array or a pasted file.
import { rpt, clamp, round } from '../../../lib/b9.js';
export default rpt({
  id: 'oversized-rows',
  code: 'B9-076',
  group: 'ops9',
  order: 2076,
  who: ['admin'],
  path: '/api/v1/b9/ops/oversized-rows',
  name: 'Oversized rows: single records that have grown far too large',
  summary:
    'Serialises every row of every table and lists those above the limit with table, id and size. One bloated row slows every save of the data file because the store rewrites everything. Typical causes are unbounded logs inside a row or very long pasted chat text.',
  fields: [{ name: 'limitKb', label: 'Limit (KB)', type: 'number', default: 50, optional: true }],
  cols: [
    { key: 'table', label: 'Table' },
    { key: 'id', label: 'Row id' },
    { key: 'kb', label: 'Size (KB)' },
  ],
  run(ctx, r) {
    const lim = clamp(r.query.limitKb, 50, 1, 100000) * 1024;
    const rows = [];
    for (const [n, t] of Object.entries(ctx.db.tables))
      for (const x of t.all()) {
        const l = JSON.stringify(x).length;
        if (l > lim) rows.push({ table: n, id: x.id, kb: round(l / 1024, 1) });
      }
    rows.sort((a, b) => b.kb - a.kb);
    return { rows: rows.slice(0, 100), summary: `${rows.length} oversized row(s).` };
  },
});
