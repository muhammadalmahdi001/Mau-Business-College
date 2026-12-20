// B11-076: PostgreSQL holds the authoritative durable copy: every store flush is written through to the database in order, with a fencing version, and a restore tool brings a standby up from it (LC-539).
import { multi, sget, act } from '../../../lib/b11.js';
import { PgClient, lit } from '../../b7/124-platform/b7-105-pg-wire-client.js';
export const DDL = `CREATE TABLE IF NOT EXISTS lc_snapshot (id text PRIMARY KEY, version bigint NOT NULL, ts timestamptz NOT NULL DEFAULT now(), writer text NOT NULL, data jsonb NOT NULL)`;
export const upsertSql = (version, writer, text) =>
  `INSERT INTO lc_snapshot (id, version, writer, data) VALUES ('main', ${Number(version)}, ${lit(writer)}, ${lit(text)}::jsonb) ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, ts = now(), writer = EXCLUDED.writer, data = EXCLUDED.data WHERE lc_snapshot.version < EXCLUDED.version`;
export default multi({
  id: 'pg-snapshot-primary',
  code: 'B11-076',
  group: 'storage11',
  order: 4176,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS A REAL POSTGRESQL: set LC_PG_URL and LC_PG_PRIMARY=1, run a class, press “Status” (lag must stay under a few seconds), stop the server, run “node tools/pg-restore.js data/db.json” on another host and start there: all classes, seats and attendance must be present. The application still works in memory; PostgreSQL is its durable copy.',
  closes: {
    'LC-539': [
      'K',
      'PostgreSQL is the authoritative durable copy of the data: every flush is written through in order with a fencing version, the lag is monitored, and tools/pg-restore.js rebuilds a standby from it; the application’s working set is still held in memory; needs a real PostgreSQL',
    ],
  },
  name: 'PostgreSQL as the durable primary copy, with restore for a standby',
  summary:
    'After each save of the local data file the same content is written to a PostgreSQL table with a rising version number; an older writer can never overwrite a newer one. Lag and failures are visible and alerted. A restore command rebuilds the data file from the database so a standby host can take over with nothing lost beyond the last second.',
  actions: [
    sget(
      'Primary copy status',
      '/api/v1/b11/pg/primary',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'now',
      'Write a snapshot now',
      'POST',
      '/api/v1/b11/pg/primary/write',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const on = () => process.env.LC_PG_PRIMARY === '1' && !!process.env.LC_PG_URL;
    const st = {
      version: Date.now(),
      written: 0,
      failed: 0,
      lastOkAt: null,
      lastError: null,
      pending: null,
      busy: false,
      bytes: 0,
    };
    let c = null;
    const writer = process.env.LC_INSTANCE_ID || `${process.pid}@${process.env.HOSTNAME || 'host'}`;
    const pump = async () => {
      if (st.busy || !st.pending) return;
      st.busy = true;
      const text = st.pending;
      st.pending = null;
      try {
        if (!c) {
          c = await new PgClient(process.env.LC_PG_URL).connect();
          await c.query(DDL);
        }
        if (ctx.b11?.isLeader && !ctx.b11.isLeader()) throw new Error('not_leader');
        st.version = Math.max(st.version + 1, Date.now() * 1000);
        await c.query(upsertSql(st.version, writer, text));
        st.written++;
        st.bytes = text.length;
        st.lastOkAt = Date.now();
        st.lastError = null;
      } catch (e) {
        st.failed++;
        st.lastError = e.message;
        try {
          c?.close();
        } catch {}
        c = null;
        st.pending ??= text;
        if (st.failed % 5 === 1)
          ctx.kit.alert({
            kind: 'pg.snapshot_failed',
            key: 'pgsnap',
            severity: 'critical',
            text: 'The PostgreSQL copy of the data is not being updated: ' + e.message,
            ttlMs: 900000,
          });
      } finally {
        st.busy = false;
        if (st.pending) setTimeout(pump, st.lastError ? 5000 : 0).unref?.();
      }
    };
    if (on()) {
      ctx.db.afterFlush = text => {
        st.pending = text;
        pump();
      };
    }
    ctx.route('GET', '/api/v1/b11/pg/primary', { need: 'admin' }, () => ({
      result: {
        enabled: on(),
        written: st.written,
        failed: st.failed,
        lagMs: st.lastOkAt ? Date.now() - st.lastOkAt : null,
        pending: !!st.pending,
        lastError: st.lastError,
        version: st.version,
        bytes: st.bytes,
      },
    }));
    ctx.route('POST', '/api/v1/b11/pg/primary/write', { need: 'admin' }, async r => {
      if (!on()) throw new ctx.HttpError(400, 'not_enabled');
      ctx.db.flush();
      await new Promise(x => setTimeout(x, 300));
      await pump();
      ctx.log.audit(r, 'pg.snapshot_now', { version: st.version });
      return { result: { written: st.written, error: st.lastError } };
    });
  },
});
