// Small from-scratch ML helpers (no dependencies): synthetic data, scaling, metrics, k-NN, sigmoid.
import { rng } from "../util.mjs";
export const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-50, Math.min(50, z))));
export const blobs = (seed, n, sep = 2) => {
  const r = rng(seed),
    X = [],
    y = [];
  for (let k = 0; k < n; k++) {
    const c = k % 2;
    X.push([r.norm() + (c ? sep : 0), r.norm() + (c ? sep * 0.6 : 0)]);
    y.push(c);
  }
  return { X, y };
};
export const scaler = (X) => {
  const d = X[0].length,
    mu = Array(d).fill(0),
    sd = Array(d).fill(0);
  X.forEach((r) => r.forEach((v, j) => (mu[j] += v / X.length)));
  X.forEach((r) => r.forEach((v, j) => (sd[j] += (v - mu[j]) ** 2 / X.length)));
  sd.forEach((v, j) => (sd[j] = Math.sqrt(v) || 1));
  return { mu, sd, apply: (A) => A.map((r) => r.map((v, j) => (v - mu[j]) / sd[j])) };
};
export const accuracy = (y, p) => y.filter((v, k) => v === p[k]).length / y.length;
export const auc = (y, s) => {
  const idx = s.map((v, k) => [v, k]).sort((a, b) => a[0] - b[0]);
  const rank = Array(s.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    for (let k = i; k <= j; k++) rank[idx[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  const n1 = y.filter((v) => v === 1).length,
    n0 = y.length - n1;
  if (!n1 || !n0) return NaN;
  return (y.reduce((t, v, k) => t + (v === 1 ? rank[k] : 0), 0) - (n1 * (n1 + 1)) / 2) / (n1 * n0);
};
export const knn = (Xtr, ytr, Xte, k) =>
  Xte.map((x) => {
    const d = Xtr.map((r, i) => [r.reduce((s, v, j) => s + (v - x[j]) ** 2, 0), ytr[i]])
        .sort((a, b) => a[0] - b[0])
        .slice(0, k),
      v = {};
    d.forEach(([, c]) => (v[c] = (v[c] || 0) + 1));
    return +Object.entries(v).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
  });
export const shuffle = (a, r) => {
  const o = [...a];
  for (let i = o.length - 1; i > 0; i--) {
    const j = r.int(0, i);
    [o[i], o[j]] = [o[j], o[i]];
  }
  return o;
};
