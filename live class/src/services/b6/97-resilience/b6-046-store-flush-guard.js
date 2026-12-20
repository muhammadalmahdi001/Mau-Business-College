// B6-046: if the JSON store cannot be written (disk full, permission), the failure is caught, the data is parked in a recovery file, and every few seconds the write is retried so no attendance is lost.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, kv } from '../../../lib/b6.js';
export default svc({
  id: 'store-flush-guard',
  code: 'B6-046',
  group: 'resilience6',
  order: 672,
  who: ['admin'],
  name: 'Store flush guard: failed writes retried and parked in a recovery file',
  closes: { 'LC-584': ['B', 'A failed store write is retried and preserved instead of silently lost'] },
  summary:
    'The store writes to disk 250 ms after a change. This service wraps that write: on failure it records the error, tries to save a recovery copy in a second place, raises an alert and retries every 5 seconds until the real write succeeds. On a clean write the recovery copy is removed.',
  actions: [get('Flush state', '/api/v1/b6/resilience/flush', kv(), { auto: true })],
  init(ctx) {
    const rec = path.join(ctx.cfg.dataDir, 'recovery');
    const st = { failures: 0, lastError: null, lastOkAt: Date.now(), pending: false, recoveryFile: null };
    const db = ctx.db;
    const orig = db.flush.bind(db);
    let retry = null;
    db.flush = () => {
      try {
        orig();
        if (st.pending) {
          st.pending = false;
          if (st.recoveryFile)
            try {
              fs.rmSync(st.recoveryFile);
            } catch {}
          st.recoveryFile = null;
          ctx.audit.append({ type: 'b6.store.flush_recovered', payload: { failures: st.failures } });
        }
        st.lastOkAt = Date.now();
      } catch (e) {
        st.failures++;
        st.lastError = String(e.message);
        st.pending = true;
        try {
          fs.mkdirSync(rec, { recursive: true });
          const f = path.join(rec, `db-${Date.now()}.json`);
          const out = {};
          for (const [k, t] of Object.entries(db.tables)) out[k] = t.all();
          fs.writeFileSync(f, JSON.stringify(out));
          st.recoveryFile = f;
        } catch {}
        ctx.integrityFailures?.put('store_flush_failed', { error: st.lastError });
        ctx.kit.alert({
          kind: 'store.flush_failed',
          severity: 'critical',
          text: 'The data store could not be written. Changes are held in memory and a recovery copy was attempted.',
          audience: 'admins',
          key: 'b6:flush',
          ttlMs: 300000,
        });
        if (!retry) {
          retry = setInterval(() => {
            try {
              db.flush();
            } catch {}
            if (!st.pending) {
              clearInterval(retry);
              retry = null;
            }
          }, 5000);
          retry.unref();
        }
      }
    };
    ctx.route('GET', '/api/v1/b6/resilience/flush', { need: 'admin' }, () => st);
  },
});
