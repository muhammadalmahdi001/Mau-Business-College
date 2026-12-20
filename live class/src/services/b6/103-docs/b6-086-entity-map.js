// B6-086: reads every stored table, infers its fields and types from the rows, and finds the links between tables from field names such as userId and sessionId.
import { svc, get, tbl } from '../../../lib/b6.js';
export const inferEntities = ctx => {
  const names = Object.keys(ctx.db.tables).sort();
  const set = new Set(names);
  const singular = n => n.replace(/ies$/, 'y').replace(/s$/, '');
  const byRef = new Map(names.map(n => [singular(n).toLowerCase().replace(/_/g, ''), n]));
  const out = [];
  for (const n of names) {
    const rows = ctx.db.t(n).all();
    const f = new Map();
    for (const r of rows.slice(0, 2000))
      for (const [k, v] of Object.entries(r)) {
        const e = f.get(k) || { types: new Set(), nulls: 0, n: 0 };
        e.n++;
        if (v === null || v === undefined) e.nulls++;
        else e.types.add(Array.isArray(v) ? 'array' : typeof v);
        f.set(k, e);
      }
    const fields = [...f.entries()].map(([k, e]) => {
      const m = /^(.+)Id$/.exec(k);
      const ref = m ? byRef.get(m[1].toLowerCase()) : null;
      return {
        name: k,
        types: [...e.types].join('|') || 'null',
        nullable: e.nulls > 0 || e.n < rows.length,
        ref: ref && set.has(ref) ? ref : null,
      };
    });
    out.push({ table: n, rows: rows.length, fields });
  }
  return out;
};
export default svc({
  id: 'entity-map',
  code: 'B6-086',
  group: 'docs6',
  order: 751,
  who: ['admin', 'auditor'],
  st: 'P',
  name: 'Entity map: tables, inferred fields and links between tables',
  closes: { 'LC-615': ['P', 'Data dictionary and entity relations inferred from stored rows'] },
  limit:
    'Inferred from rows actually stored, so empty tables show no fields and rare fields can be missed. Links are guessed from field names (userId → users) and must be reviewed before they become foreign keys.',
  summary:
    'One row per table with its row count and links; the detail call returns every field with its type, whether it can be empty and which table it points to.',
  actions: [
    get(
      'Entities',
      '/api/v1/b6/docs/entities',
      tbl('rows', 'table|Table', 'rows|Rows', 'fields|Fields', 'links|Links to'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.inferEntities = () => inferEntities(ctx);
    ctx.route('GET', '/api/v1/b6/docs/entities', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const e = inferEntities(ctx);
      return {
        rows: e.map(x => ({
          table: x.table,
          rows: x.rows,
          fields: x.fields.length,
          links: [...new Set(x.fields.filter(f => f.ref).map(f => f.ref))].join(', '),
        })),
        detail: e,
      };
    });
  },
});
