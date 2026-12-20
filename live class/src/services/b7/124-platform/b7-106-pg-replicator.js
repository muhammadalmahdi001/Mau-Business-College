// B7-106: a live one-way copy of the application’s tables into PostgreSQL as JSON rows, usable as a warm standby or for reporting.
import crypto from 'node:crypto';
import { autoSvc, b7t } from '../../../lib/b7.js';
import { PgClient, lit } from './b7-105-pg-wire-client.js';
const SKIP = /token|secret|nonce|session_key|refresh|^kv$|^b7_(sms|push_subs|credentials)$/i;
export default autoSvc({
  id: 'pg-replicator',
  code: 'B7-106',
  group: 'platform7',
  order: 988,
  name: 'PostgreSQL replicator: changed rows of every table copied to PostgreSQL as JSON every few minutes',
  who: ['admin'],
  st: 'K',
  limit:
    'TEST AGAINST A REAL POSTGRESQL: set LC_PG_URL, switch “Enabled” on, wait one interval, then run SELECT table_name, count(*) FROM lc_rows GROUP BY 1. Row hashing, change detection, batching and SQL quoting are tested with a fake client; the real database has never been written to.',
  summary:
    'Creates table lc_rows(table_name, id, doc jsonb, updated_at). Every interval each table’s rows are hashed; new or changed rows are written in batches of 200 with INSERT … ON CONFLICT DO UPDATE, rows that disappeared are deleted. Tables whose names contain token, secret, nonce, refresh or the key-value settings table are never copied. Off by default; needs LC_PG_URL.',
  def: { enabled: false, batch: 200 },
  labels: { enabled: 'Enabled', batch: 'Rows per statement' },
  ranges: { batch: '10..1000' },
  everyMs: 300000,
  rows: 'tables',
  cols: [
    { key: 'table', label: 'Table' },
    { key: 'rows', label: 'Rows' },
    { key: 'sent', label: 'Sent last run' },
    { key: 'deleted', label: 'Deleted last run' },
  ],
  init(ctx) {
    ctx.b7 = ctx.b7 || {};
    ctx.b7.pgDiff = (prev, rows) => {
      const next = new Map(
        rows.map(r => [String(r.id), crypto.createHash('sha1').update(JSON.stringify(r)).digest('hex')]),
      );
      const changed = rows.filter(r => prev.get(String(r.id)) !== next.get(String(r.id)));
      const gone = [...prev.keys()].filter(id => !next.has(id));
      return { next, changed, gone };
    };
    ctx.b7.pgStatements = (table, changed, gone, batch) => {
      const out = [];
      for (let i = 0; i < changed.length; i += batch)
        out.push(
          'INSERT INTO lc_rows(table_name,id,doc,updated_at) VALUES ' +
            changed
              .slice(i, i + batch)
              .map(r => `(${lit(table)},${lit(r.id)},${lit(JSON.stringify(r))}::jsonb,now())`)
              .join(',') +
            ' ON CONFLICT (table_name,id) DO UPDATE SET doc=EXCLUDED.doc, updated_at=now()',
        );
      for (let i = 0; i < gone.length; i += batch)
        out.push(
          `DELETE FROM lc_rows WHERE table_name=${lit(table)} AND id IN (${gone
            .slice(i, i + batch)
            .map(lit)
            .join(',')})`,
        );
      return out;
    };
  },
  async run(ctx, cfg) {
    if (!cfg.enabled) return { skipped: 'disabled' };
    if (!process.env.LC_PG_URL) return { skipped: 'LC_PG_URL not set' };
    const st = (ctx.b7.pgState ||= new Map());
    const report = [];
    const c = new PgClient(process.env.LC_PG_URL);
    try {
      await c.connect();
      await c.query(
        'CREATE TABLE IF NOT EXISTS lc_rows (table_name text NOT NULL, id text NOT NULL, doc jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (table_name, id))',
      );
      const names = new Set([...Object.keys(ctx.db.raw || {}), ...Object.keys(ctx.db.tables || {})]);
      for (const t of names) {
        if (SKIP.test(t)) continue;
        const rows = ctx.db.t(t).all();
        const prev = st.get(t) || new Map();
        const d = ctx.b7.pgDiff(prev, rows);
        let sent = 0;
        for (const sql of ctx.b7.pgStatements(t, d.changed, d.gone, cfg.batch)) await c.query(sql);
        sent = d.changed.length;
        st.set(t, d.next);
        report.push({ table: t, rows: rows.length, sent, deleted: d.gone.length });
      }
    } finally {
      c.close();
    }
    ctx.b7.pgLast = report;
    return { tables: report.length, sent: report.reduce((s, x) => s + x.sent, 0) };
  },
  extra: ctx => ({ tables: ctx.b7?.pgLast || [] }),
});
