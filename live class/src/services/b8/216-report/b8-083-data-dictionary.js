// B8-083: inferred schema of every table: field names, observed types, how often empty, how many distinct values. No sample values for personal fields.
import { rpt, round } from '../../../lib/b8.js';
const PII = /name|email|phone|text|body|answer|note|ip|token|hash|secret|password|address|msisdn|externalId/i;
export default rpt({
  id: 'data-dictionary',
  code: 'B8-083',
  group: 'report8',
  order: 1513,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/reports/data-dictionary',
  name: 'Data dictionary: what each stored table contains, inferred from the data',
  summary:
    'Reads up to 500 rows of each table and reports each field: the types seen, percent of rows where it is empty and the number of distinct values. A short example is shown only for fields whose names do not look personal (names, e-mail, phone, text, tokens, hashes). Meant for the college’s data-protection documentation and for portal integration.',
  fields: [{ name: 'table', label: 'Table (blank = all)', type: 'text', optional: true }],
  cols: [
    { key: 'table', label: 'Table' },
    { key: 'field', label: 'Field' },
    { key: 'types', label: 'Types' },
    { key: 'emptyPct', label: 'Empty %' },
    { key: 'distinct', label: 'Distinct' },
    { key: 'example', label: 'Example' },
  ],
  run(ctx, r) {
    const names = [...new Set([...Object.keys(ctx.db.raw || {}), ...Object.keys(ctx.db.tables || {})])];
    const only = String(r.query.table || '');
    const rows = [];
    for (const tn of names.filter(n => !only || n === only).sort()) {
      const all = ctx.db.t(tn).all().slice(0, 500);
      if (!all.length) {
        rows.push({ table: tn, field: '(empty table)', types: '', emptyPct: null, distinct: 0, example: '' });
        continue;
      }
      const F = new Map();
      for (const row of all)
        for (const [k, v] of Object.entries(row)) {
          const x = F.get(k) || { types: new Set(), empty: 0, vals: new Set(), ex: undefined };
          x.types.add(Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
          if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) x.empty++;
          if (typeof v !== 'object') x.vals.add(v);
          if (x.ex === undefined && typeof v !== 'object' && v !== '' && v !== null) x.ex = v;
          F.set(k, x);
        }
      for (const [k, x] of F)
        rows.push({
          table: tn,
          field: k,
          types: [...x.types].join('/'),
          emptyPct: round(
            (100 * (x.empty + (all.length - [...all].filter(rw => k in rw).length))) / all.length,
            1,
          ),
          distinct: x.vals.size,
          example: PII.test(k) ? '(withheld)' : String(x.ex ?? '').slice(0, 30),
        });
    }
    return {
      rows: rows.slice(0, 3000),
      tables: new Set(rows.map(x => x.table)).size,
      summary: `${new Set(rows.map(x => x.table)).size} table(s), ${rows.length} field(s).`,
    };
  },
});
