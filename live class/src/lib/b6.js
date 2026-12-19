// Batch-6 helpers (NOT a feature). Re-exports the batch-5 builders (svc/get/act/tbl/kv/F) and adds small shared helpers.
// Status letters in svc({st}): B = built, P = partial (limit stated), K = black box (code complete; only a test needing missing tooling remains).
export * from './b5.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export const b6t = ctx => n => ctx.db.t('b6_' + n);
export const sha = s => crypto.createHash('sha256').update(s).digest('hex');
export const hmac = (k, s, alg = 'sha256') => crypto.createHmac(alg, k).update(s).digest('hex');
export const sha256File = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export const sstr = (v, d = '') => (v === undefined || v === null ? d : String(v));
export const adminOnly = { need: 'admin' };
export const staffRoles = { need: 'any', roles: ['trainer', 'admin'] };
export const secretOf = ctx => ctx.cfg.secrets.tokenSecret;
// guard: refuse paths that escape a base dir
export const inside = (base, p) => {
  const b = path.resolve(base),
    x = path.resolve(p);
  return x === b || x.startsWith(b + path.sep);
};
// run `fn` on every row of the ledger without loading everything twice
export const ledgerEvents = ctx => ctx.audit.read();
export const ago = ms => {
  const s = Math.round(ms / 1000);
  return s < 90
    ? s + 's'
    : s < 5400
      ? Math.round(s / 60) + 'm'
      : s < 172800
        ? Math.round(s / 3600) + 'h'
        : Math.round(s / 86400) + 'd';
};
// Autonomous service builder: registers GET status + PUT config routes and a timer through kit.auto. o = {id, code, group, name, summary, def, labels, ranges, everyMs, run(ctx,cfg), extra(ctx,cfg,r), rows, cols, st, limit, closes, init(ctx), order}
import { autoUi } from '../core/kit.js';
export const autoSvc = o => ({
  id: o.id,
  order: o.order ?? 500,
  group: o.group,
  codes: { [o.code]: [o.st || 'B', o.name, ...(o.limit ? [o.limit] : [])] },
  closes: o.closes,
  ui: autoUi(o.id, {
    title: o.title || o.name.split(':')[0],
    summary: o.summary,
    def: o.def || {},
    labels: o.labels,
    rows: o.rows,
    cols: o.cols,
    who: o.who,
  }),
  init(ctx) {
    o.init?.(ctx);
    ctx.kit.auto(o.id, o.def || {}, {
      ranges: o.ranges,
      title: o.title || o.name.split(':')[0],
      every: [o.everyMs ?? 600000, c => o.run(ctx, c)],
      extra: (r, c) => (o.extra ? o.extra(ctx, c, r) : {}),
    });
  },
});
