// B5-095: serialized size in bytes of every store table, rows, average row size and growth since the previous reading.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'table-size-report',
  code: 'B5-095',
  group: 'platform3',
  order: 461,
  who: ['admin'],
  name: 'Table size report: bytes, rows and growth per store table',
  summary:
    'Measures the real JSON size of each table (the store is a JSON file, so bytes are what must fit in memory and on disk). Shows the largest tables first with average row size and the change since the last time this report was read in this run.',
  actions: [
    get(
      'Measure',
      '/api/v1/b5/platform/table-sizes',
      tbl(
        'rows',
        'name|Table',
        'rows|Rows',
        'kb|Size (KB)',
        'avgBytes|Avg row (bytes)',
        'deltaKb|Δ since last reading (KB)',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    let last = new Map();
    ctx.route('GET', '/api/v1/b5/platform/table-sizes', { need: 'admin' }, r => {
      const rows = Object.entries(ctx.db.tables)
        .map(([name, t]) => {
          const all = t.all();
          const b = Buffer.byteLength(JSON.stringify(all));
          return { name, rows: all.length, bytes: b };
        })
        .sort((a, b) => b.bytes - a.bytes);
      const cur = new Map(rows.map(x => [x.name, x.bytes]));
      const out = rows.map(x => ({
        name: x.name,
        rows: x.rows,
        kb: Math.round(x.bytes / 102.4) / 10,
        avgBytes: x.rows ? Math.round(x.bytes / x.rows) : 0,
        deltaKb: last.has(x.name) ? Math.round((x.bytes - last.get(x.name)) / 102.4) / 10 : null,
      }));
      last = cur;
      return { totalKb: Math.round(rows.reduce((a, x) => a + x.bytes, 0) / 102.4) / 10, rows: out };
    });
  },
});
