// Batch-11 helpers (NOT a feature). Re-exports batch-10 helpers and adds the b11 table prefix plus small shared pieces used by several b11 services.
// Status letters in svc({st}) / rpt({st}): B = built and exercised by tools/tests11, P = partial (limit stated), K = black box (code complete and wired end to end; only a test that needs a device, a browser, an outside service, credentials or root remains).
export * from './b10.js';
import crypto from 'node:crypto';
export const b11t = ctx => n => ctx.db.t('b11_' + n);
// per-user JSON preference kept in the shared kv table (same pattern as b8 prefs, own prefix)
export const prefs11 = (ctx, feature) => ({
  get: (uid, def = {}) => ({ ...def, ...(ctx.db.t('kv').get('b11pref:' + feature + ':' + uid)?.v || {}) }),
  set: (uid, v) => {
    const id = 'b11pref:' + feature + ':' + uid,
      K = ctx.db.t('kv');
    if (K.get(id)) K.update(id, { v });
    else K.insert({ id, v });
    return v;
  },
});
export const kvGet = (ctx, key, def) => ctx.db.t('kv').get(key)?.v ?? def;
export const kvSet = (ctx, key, v) => {
  const K = ctx.db.t('kv');
  if (K.get(key)) K.update(key, { v });
  else K.insert({ id: key, v });
  return v;
};
export const num = (v, d, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
};
export const oneOf = (v, list, d) => (list.includes(v) ? v : d);
export const sha256 = s => crypto.createHash('sha256').update(s).digest('hex');
export const hmac256 = (k, s) => crypto.createHmac('sha256', k).update(s).digest('hex');
export const ENV = (k, d = '') => process.env[k] ?? d;
