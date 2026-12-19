import { need } from "./util.mjs";
export const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
export const variance = (a, s = true) => {
  const m = mean(a);
  return a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - (s ? 1 : 0));
};
export const sd = (a, s = true) => Math.sqrt(variance(a, s));
export const quantile = (a, p) => {
  const s = [...a].sort((x, y) => x - y),
    h = (s.length - 1) * p,
    lo = Math.floor(h);
  return s[lo] + (h - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]);
};
export const median = (a) => quantile(a, 0.5);
export const nums = (a, name = "data") => {
  need(Array.isArray(a) && a.length > 0, `${name} must be a non-empty array`);
  const r = a.map(Number);
  need(r.every(Number.isFinite), `${name} contains non-numeric values`);
  return r;
};
export const lgamma = (x) => {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155,
    0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let y = x,
    t = x + 5.5;
  t -= (x + 0.5) * Math.log(t);
  let s = 1.000000000190015;
  for (const k of c) s += k / ++y;
  return -t + Math.log((2.5066282746310005 * s) / x);
};
const betacf = (a, b, x) => {
  const qab = a + b,
    qap = a + 1,
    qam = a - 1;
  let c = 1,
    d = 1 - (qab * x) / qap;
  if (Math.abs(d) < 1e-30) d = 1e-30;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + aa / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-13) break;
  }
  return h;
};
export const ibeta = (x, a, b) => {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  return x < (a + 1) / (a + b + 2)
    ? (bt * betacf(a, b, x)) / a
    : 1 - (bt * betacf(b, a, 1 - x)) / b;
};
export const tcdf = (t, df) => {
  const p = 0.5 * ibeta(df / (df + t * t), df / 2, 0.5);
  return t > 0 ? 1 - p : p;
};
export const tinv = (p, df) => {
  let lo = -100,
    hi = 100;
  for (let i = 0; i < 200; i++) {
    const m = (lo + hi) / 2;
    tcdf(m, df) < p ? (lo = m) : (hi = m);
  }
  return (lo + hi) / 2;
};
export const gammp = (a, x) => {
  if (x <= 0) return 0;
  if (x < a + 1) {
    let ap = a,
      s = 1 / a,
      del = s;
    for (let n = 0; n < 500; n++) {
      ap++;
      del *= x / ap;
      s += del;
      if (Math.abs(del) < Math.abs(s) * 1e-13) break;
    }
    return s * Math.exp(-x + a * Math.log(x) - lgamma(a));
  }
  let b = x + 1 - a,
    c = 1e300,
    d = 1 / b,
    h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-13) break;
  }
  return 1 - Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
};
export const chi2sf = (x, df) => 1 - gammp(df / 2, x / 2);
export const erf = (x) => {
  const s = Math.sign(x);
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-x * x);
  return s * y;
};
export const ncdf = (x) => 0.5 * (1 + erf(x / Math.SQRT2));
export const ninv = (p) => {
  let lo = -10,
    hi = 10;
  for (let i = 0; i < 100; i++) {
    const m = (lo + hi) / 2;
    ncdf(m) < p ? (lo = m) : (hi = m);
  }
  return (lo + hi) / 2;
};
export const solve = (A, b) => {
  const n = b.length,
    M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    need(Math.abs(M[p][i]) > 1e-12, "Singular system (collinear predictors?)");
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++)
      if (r !== i) {
        const k = M[r][i] / M[i][i];
        for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c];
      }
  }
  return M.map((r, i) => r[n] / r[i]);
};
export const ols = (X, y) => {
  const k = X[0].length,
    XtX = Array.from({ length: k }, (_, i) =>
      Array.from({ length: k }, (_, j) => X.reduce((s, r) => s + r[i] * r[j], 0)),
    );
  const Xty = Array.from({ length: k }, (_, i) => X.reduce((s, r, t) => s + r[i] * y[t], 0));
  return solve(XtX, Xty);
};
export const rank = (a) => {
  const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]),
    r = Array(a.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) r[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
};
export const pearson = (x, y) => {
  const mx = mean(x),
    my = mean(y);
  let sxy = 0,
    sxx = 0,
    syy = 0;
  x.forEach((v, i) => {
    sxy += (v - mx) * (y[i] - my);
    sxx += (v - mx) ** 2;
    syy += (y[i] - my) ** 2;
  });
  return sxy / Math.sqrt(sxx * syy);
};
