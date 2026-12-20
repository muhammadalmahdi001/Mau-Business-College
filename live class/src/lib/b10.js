// Batch-10 helpers (NOT a feature). Re-exports batch-9 helpers and adds the b10 table prefix.
// Status letters in svc({st}) / rpt({st}): B = built and exercised by tools/tests10, P = partial (limit stated), K = black box (code complete and wired end to end; only a test that needs a device, browser build, outside service or credentials remains).
export * from './b9.js';
export const b10t = ctx => n => ctx.db.t('b10_' + n);
