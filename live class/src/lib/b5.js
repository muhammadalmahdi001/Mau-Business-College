// Batch-5 helpers (NOT a feature). Re-exports the batch-4 builders and adds shared read-only maths/data helpers. Status letters in svc({st}): B = built, P = partial (limit stated), K = black box (code complete, needs a browser/real-device test; limit text says what to test).
export * from './b4.js';
export const DAYMS = 86400000,
  HOURMS = 3600000,
  MINMS = 60000;
// Wilson score interval for k successes of n (95% by default)
export const wilson = (k, n, z = 1.96) => {
  if (!n) return null;
  const p = k / n,
    d = 1 + (z * z) / n,
    c = p + (z * z) / (2 * n),
    m = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return { lo: Math.max(0, (c - m) / d), hi: Math.min(1, (c + m) / d), p };
};
export const r1 = (x, d = 1) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
export const runs = (arr, pred) => {
  const out = [];
  let cur = 0,
    best = 0;
  for (const x of arr) {
    if (pred(x)) {
      cur++;
      best = Math.max(best, cur);
    } else cur = 0;
  }
  return { current: cur, longest: best };
};
export const median = a => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export const quant = (a, q) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y),
    p = (s.length - 1) * q,
    lo = Math.floor(p),
    hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
};
export const zscores = a => {
  const n = a.length;
  if (n < 3) return a.map(() => null);
  const m = a.reduce((x, y) => x + y, 0) / n;
  const sd = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (n - 1));
  return a.map(v => (sd ? (v - m) / sd : 0));
};
export const hhmm = ms => new Date(ms + 3 * 3600000).toISOString().slice(11, 16); // Africa/Nairobi (UTC+3, no DST)
export const dayKey = ms => new Date(ms + 3 * 3600000).toISOString().slice(0, 10);
export const wd = ms => new Date(ms + 3 * 3600000).getUTCDay();
// own-table helper: rows of b5 tables are created lazily by the store
export const b5t = ctx => n => ctx.db.t('b5_' + n);
