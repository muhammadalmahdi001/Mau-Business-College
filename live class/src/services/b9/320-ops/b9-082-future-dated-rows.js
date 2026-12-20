// B9-082: rows whose creation or event time lies in the future — the sign of a wrong clock or a bad import.
import { rpt, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'future-dated-rows',
  code: 'B9-082',
  group: 'ops9',
  order: 2082,
  who: ['admin'],
  path: '/api/v1/b9/ops/future-dated',
  name: 'Future-dated rows: records stamped with a time that has not happened yet',
  summary:
    'Checks createdAt, ts, submittedAt and startedAt of every row against the server clock plus a tolerance (default 10 minutes). Planned session times are not checked because they are meant to be in the future. A cluster in one table points to the client or import that wrote it.',
  fields: [{ name: 'toleranceMin', label: 'Tolerance (min)', type: 'number', default: 10, optional: true }],
  cols: [
    { key: 'table', label: 'Table' },
    { key: 'rows', label: 'Rows' },
    { key: 'field', label: 'Field' },
    { key: 'maxAheadMin', label: 'Furthest ahead (min)' },
  ],
  run(ctx, r) {
    const lim = Date.now() + clamp(r.query.toleranceMin, 10, 0, 1440) * 60000;
    const out = new Map();
    for (const [n, t] of Object.entries(ctx.db.tables))
      for (const x of t.all())
        for (const f of ['createdAt', 'ts', 'submittedAt', 'startedAt']) {
          if (typeof x[f] === 'number' && x[f] > lim) {
            const k = n + '|' + f;
            const o = out.get(k) || out.set(k, { n: 0, max: 0 }).get(k);
            o.n++;
            o.max = Math.max(o.max, x[f] - Date.now());
          }
        }
    const rows = [...out]
      .map(([k, o]) => ({
        table: k.split('|')[0],
        rows: o.n,
        field: k.split('|')[1],
        maxAheadMin: Math.round(o.max / 60000),
      }))
      .sort((a, b) => b.rows - a.rows);
    return { rows, summary: `${rows.length} table/field pair(s) with future stamps.` };
  },
});
