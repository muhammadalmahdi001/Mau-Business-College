// Batch-12 helpers (NOT a feature). Re-exports batch-11 helpers and adds the b12 table prefix.
// Status letters in svc({st}) / rpt({st}): B = built and exercised by tools/tests12, P = partial (limit stated), K = black box (code complete and wired end to end; only a test that needs a browser, a device, another machine, root privileges or an outside service remains).
export * from './b11.js';
export const b12t = ctx => n => ctx.db.t('b12_' + n);
