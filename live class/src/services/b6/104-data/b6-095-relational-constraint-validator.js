// B6-095: before any migration, checks the stored data against the constraints the schema generator will create: unique ids, required values, one type per field and no rows that point at a missing parent.
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'relational-constraint-validator',
  code: 'B6-095',
  group: 'data6',
  order: 762,
  who: ['admin'],
  name: 'Relational constraint validator: duplicates, orphans, mixed types, missing ids',
  closes: { 'LC-540': ['B', 'Data checked against the constraints a relational schema would impose'] },
  summary:
    'Reports rows without an id, duplicate ids, fields that hold more than one type, and rows whose link field (for example userId) names a row that does not exist. Each finding names table, field and a sample row id.',
  actions: [
    get(
      'Findings',
      '/api/v1/b6/data/constraints',
      tbl('rows', 'table|Table', 'kind|Problem', 'field|Field', 'count|Rows', 'sample|Sample id'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/data/constraints', { need: 'admin' }, () => {
      const ent = ctx.inferEntities();
      const ids = new Map(
        ent.map(e => [
          e.table,
          new Set(
            ctx.db
              .t(e.table)
              .all()
              .map(r => r.id),
          ),
        ]),
      );
      const rows = [];
      for (const e of ent) {
        const all = ctx.db.t(e.table).all();
        const seen = new Set();
        let dup = 0,
          noid = 0,
          sd = null;
        for (const r of all) {
          if (r.id === undefined || r.id === null) noid++;
          else if (seen.has(r.id)) {
            dup++;
            sd ||= r.id;
          } else seen.add(r.id);
        }
        if (noid) rows.push({ table: e.table, kind: 'missing id', field: 'id', count: noid, sample: '' });
        if (dup) rows.push({ table: e.table, kind: 'duplicate id', field: 'id', count: dup, sample: sd });
        for (const f of e.fields) {
          if (f.types.includes('|'))
            rows.push({
              table: e.table,
              kind: 'mixed types',
              field: f.name,
              count: all.length,
              sample: f.types,
            });
          if (f.ref) {
            let n = 0,
              s = null;
            for (const r of all) {
              const v = r[f.name];
              if (v !== null && v !== undefined && typeof v === 'string' && !ids.get(f.ref).has(v)) {
                n++;
                s ||= r.id;
              }
            }
            if (n)
              rows.push({
                table: e.table,
                kind: 'orphan link',
                field: f.name + ' → ' + f.ref,
                count: n,
                sample: s,
              });
          }
        }
      }
      return { tables: ent.length, rows, clean: !rows.length };
    });
  },
});
