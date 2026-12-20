// B6-094: writes the stored data as PostgreSQL INSERT statements in dependency order (parents before children), with strings escaped and objects as JSON.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, kv } from '../../../lib/b6.js';
import { pgType } from './b6-093-postgres-ddl-generator.js';
const lit = (v, type) =>
  v === null || v === undefined
    ? 'NULL'
    : type === 'jsonb'
      ? `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`
      : typeof v === 'string'
        ? `'${v.replace(/'/g, "''").replace(/\0/g, '')}'`
        : typeof v === 'boolean'
          ? v
            ? 'TRUE'
            : 'FALSE'
          : String(v);
export const order = ent => {
  const names = ent.map(e => e.table);
  const deps = new Map(
    ent.map(e => [e.table, new Set(e.fields.filter(f => f.ref && f.ref !== e.table).map(f => f.ref))]),
  );
  const out = [],
    seen = new Set();
  const visit = (n, stack = new Set()) => {
    if (seen.has(n) || stack.has(n)) return;
    stack.add(n);
    for (const d of deps.get(n) || []) if (names.includes(d)) visit(d, stack);
    seen.add(n);
    out.push(n);
  };
  names.forEach(n => visit(n));
  return out;
};
export default svc({
  id: 'postgres-data-export',
  code: 'B6-094',
  group: 'data6',
  order: 761,
  who: ['admin'],
  st: 'K',
  name: 'PostgreSQL data export: INSERT statements in dependency order',
  closes: { 'LC-539': ['P', 'Data export to PostgreSQL SQL; needs a real load test'] },
  limit:
    'TEST ON POSTGRESQL: run schema.postgres.sql then data.postgres.sql in psql and compare row counts with the validator (B6-095). No PostgreSQL server was available here.',
  summary:
    'Tables are ordered so parents load before children (cycles are broken at the first repeat). Values follow the types chosen by B6-093; the file is written to the data directory’s docs folder and the counts are returned.',
  actions: [get('Export', '/api/v1/b6/data/postgres-export', kv(), { auto: true })],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/data/postgres-export', { need: 'admin' }, () => {
      const ent = ctx.inferEntities();
      const by = new Map(ent.map(e => [e.table, e]));
      const lines = ['BEGIN;'];
      let rows = 0;
      for (const n of order(ent)) {
        const e = by.get(n);
        const types = Object.fromEntries(e.fields.map(f => [f.name, pgType(f.name, f.types)]));
        for (const r of ctx.db.t(n).all()) {
          const ks = Object.keys(r);
          lines.push(
            `INSERT INTO "${n}" (${ks.map(k => '"' + k + '"').join(', ')}) VALUES (${ks.map(k => lit(r[k], types[k] || 'jsonb')).join(', ')});`,
          );
          rows++;
        }
      }
      lines.push('COMMIT;');
      const dir = path.join(ctx.cfg.dataDir, 'docs');
      fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, 'data.postgres.sql');
      fs.writeFileSync(f, lines.join('\n') + '\n');
      return { file: f, tables: ent.length, rows, bytes: fs.statSync(f).size };
    });
  },
});
