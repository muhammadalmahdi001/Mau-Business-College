// B9-083: row ids that do not look like the prefix_random pattern the store generates.
import { rpt } from '../../../lib/b9.js';
export default rpt({
  id: 'id-format-audit',
  code: 'B9-083',
  group: 'ops9',
  order: 2083,
  who: ['admin'],
  path: '/api/v1/b9/ops/id-format',
  name: 'ID format audit: rows with hand-made or malformed ids',
  summary:
    'The store makes ids of the form abc_Xxxxxxxx. Rows with other shapes (spaces, empty, non-text) are counted per table with an example; key-value rows and rows deliberately keyed by external ids are skipped. Odd ids often come from imports and break links and lookups.',
  cols: [
    { key: 'table', label: 'Table' },
    { key: 'odd', label: 'Odd ids' },
    { key: 'of', label: 'Rows' },
    { key: 'example', label: 'Example' },
  ],
  run(ctx) {
    const rx = /^[a-z0-9]{2,6}_[A-Za-z0-9_-]{4,}$/;
    const rows = [];
    for (const [n, t] of Object.entries(ctx.db.tables)) {
      if (n === 'kv') continue;
      const all = t.all();
      const odd = all.filter(x => typeof x.id !== 'string' || !rx.test(x.id));
      if (odd.length)
        rows.push({ table: n, odd: odd.length, of: all.length, example: String(odd[0].id).slice(0, 40) });
    }
    return { rows, summary: `${rows.length} table(s) with odd ids.` };
  },
});
