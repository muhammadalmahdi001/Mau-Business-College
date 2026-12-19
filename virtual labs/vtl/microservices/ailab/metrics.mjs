// Evaluation metrics. Classification works on integer class indices 0..K-1 (the estimators encode labels
// for you); probabilities are arrays of K-length rows. Regression works on plain number arrays.
import { Rng } from "./rng.mjs";
import { mean, std, median, quantile, ranks, sqDist, argmax, argsort, round } from "./linalg.mjs";
import { chi2sf } from "./special.mjs";

const uniqueSorted = (...arrays) =>
  [...new Set(arrays.flatMap((a) => Array.from(a)))].sort((x, y) => x - y);

// ---------------------------------------------------------------------------------------------
// Classification on hard labels
// ---------------------------------------------------------------------------------------------
export function confusionMatrix(yTrue, yPred, labels = uniqueSorted(yTrue, yPred)) {
  const pos = new Map(labels.map((l, i) => [l, i]));
  const matrix = labels.map(() => new Array(labels.length).fill(0));
  for (let i = 0; i < yTrue.length; i++) {
    const r = pos.get(yTrue[i]);
    const c = pos.get(yPred[i]);
    if (r !== undefined && c !== undefined) matrix[r][c]++;
  }
  return { labels, matrix };
}

export function accuracy(yTrue, yPred) {
  let ok = 0;
  for (let i = 0; i < yTrue.length; i++) if (yTrue[i] === yPred[i]) ok++;
  return yTrue.length ? ok / yTrue.length : NaN;
}

export function classificationReport(yTrue, yPred, labels = uniqueSorted(yTrue, yPred)) {
  const { matrix } = confusionMatrix(yTrue, yPred, labels);
  const K = labels.length;
  const n = yTrue.length;
  const perClass = labels.map((label, k) => {
    const tp = matrix[k][k];
    let fp = 0;
    let fn = 0;
    for (let j = 0; j < K; j++) {
      if (j !== k) {
        fp += matrix[j][k];
        fn += matrix[k][j];
      }
    }
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    const specificity = n - tp - fn ? (n - tp - fp - fn) / (n - tp - fn) : 0;
    return { label, precision, recall, f1, specificity, support: tp + fn, tp, fp, fn };
  });
  const sumTp = perClass.reduce((s, c) => s + c.tp, 0);
  const sumFp = perClass.reduce((s, c) => s + c.fp, 0);
  const sumFn = perClass.reduce((s, c) => s + c.fn, 0);
  const microP = sumTp + sumFp ? sumTp / (sumTp + sumFp) : 0;
  const microR = sumTp + sumFn ? sumTp / (sumTp + sumFn) : 0;
  const totalSupport = perClass.reduce((s, c) => s + c.support, 0) || 1;
  const avg = (key, weighted) =>
    perClass.reduce((s, c) => s + c[key] * (weighted ? c.support / totalSupport : 1 / K), 0);
  return {
    perClass,
    accuracy: sumTp / (n || 1),
    balancedAccuracy: avg("recall", false),
    macro: {
      precision: avg("precision", false),
      recall: avg("recall", false),
      f1: avg("f1", false),
    },
    weighted: {
      precision: avg("precision", true),
      recall: avg("recall", true),
      f1: avg("f1", true),
    },
    micro: {
      precision: microP,
      recall: microR,
      f1: microP + microR ? (2 * microP * microR) / (microP + microR) : 0,
    },
    mcc: matthews(matrix),
    kappa: cohenKappa(matrix),
    confusion: { labels, matrix },
  };
}

// Multiclass Matthews correlation coefficient from a confusion matrix.
export function matthews(matrix) {
  const K = matrix.length;
  const rowSum = matrix.map((r) => r.reduce((p, q) => p + q, 0));
  const colSum = Array.from({ length: K }, (_, j) => matrix.reduce((s, r) => s + r[j], 0));
  const n = rowSum.reduce((p, q) => p + q, 0);
  const correct = matrix.reduce((s, r, i) => s + r[i], 0);
  const cov = correct * n - rowSum.reduce((s, v, k) => s + v * colSum[k], 0);
  const vp = n * n - colSum.reduce((s, v) => s + v * v, 0);
  const vt = n * n - rowSum.reduce((s, v) => s + v * v, 0);
  return vp > 0 && vt > 0 ? cov / Math.sqrt(vp * vt) : 0;
}

export function cohenKappa(matrix) {
  const K = matrix.length;
  const n = matrix.reduce((s, r) => s + r.reduce((p, q) => p + q, 0), 0);
  if (!n) return 0;
  const po = matrix.reduce((s, r, i) => s + r[i], 0) / n;
  let pe = 0;
  for (let k = 0; k < K; k++)
    pe += (matrix[k].reduce((p, q) => p + q, 0) / n) * (matrix.reduce((s, r) => s + r[k], 0) / n);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

// ---------------------------------------------------------------------------------------------
// Binary scoring: ROC, precision-recall, thresholds
// ---------------------------------------------------------------------------------------------
export function aucRoc(yTrue, scores) {
  const n1 = yTrue.reduce((s, v) => s + (v === 1 ? 1 : 0), 0);
  const n0 = yTrue.length - n1;
  if (!n1 || !n0) return NaN;
  const r = ranks(scores);
  let sumPos = 0;
  for (let i = 0; i < yTrue.length; i++) if (yTrue[i] === 1) sumPos += r[i];
  return (sumPos - (n1 * (n1 + 1)) / 2) / (n1 * n0);
}

export function rocCurve(yTrue, scores) {
  const order = argsort(scores, true);
  const P = yTrue.reduce((s, v) => s + (v === 1 ? 1 : 0), 0);
  const N = yTrue.length - P;
  const fpr = [0];
  const tpr = [0];
  const thresholds = [Infinity];
  let tp = 0;
  let fp = 0;
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (yTrue[i] === 1) tp++;
    else fp++;
    if (k === order.length - 1 || scores[order[k + 1]] !== scores[i]) {
      fpr.push(N ? fp / N : 0);
      tpr.push(P ? tp / P : 0);
      thresholds.push(scores[i]);
    }
  }
  let auc = 0;
  for (let i = 1; i < fpr.length; i++) auc += ((fpr[i] - fpr[i - 1]) * (tpr[i] + tpr[i - 1])) / 2;
  return { fpr, tpr, thresholds, auc };
}

export function prCurve(yTrue, scores) {
  const order = argsort(scores, true);
  const P = yTrue.reduce((s, v) => s + (v === 1 ? 1 : 0), 0);
  const precision = [];
  const recall = [];
  const thresholds = [];
  let tp = 0;
  let fp = 0;
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    if (yTrue[i] === 1) tp++;
    else fp++;
    if (k === order.length - 1 || scores[order[k + 1]] !== scores[i]) {
      precision.push(tp / (tp + fp));
      recall.push(P ? tp / P : 0);
      thresholds.push(scores[i]);
    }
  }
  let ap = 0;
  let prevR = 0;
  for (let i = 0; i < recall.length; i++) {
    ap += (recall[i] - prevR) * precision[i];
    prevR = recall[i];
  }
  return { precision, recall, thresholds, ap };
}

export const averagePrecision = (yTrue, scores) => prCurve(yTrue, scores).ap;

export function binaryAtThreshold(yTrue, scores, threshold) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const pred = scores[i] >= threshold ? 1 : 0;
    if (pred === 1) {
      if (yTrue[i] === 1) tp++;
      else fp++;
    } else if (yTrue[i] === 1) fn++;
    else tn++;
  }
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const fpr = fp + tn ? fp / (fp + tn) : 0;
  return {
    threshold,
    tp,
    fp,
    tn,
    fn,
    precision,
    recall,
    fpr,
    specificity: 1 - fpr,
    f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0,
    accuracy: (tp + tn) / (yTrue.length || 1),
    selectionRate: (tp + fp) / (yTrue.length || 1),
  };
}

// Choose an operating threshold by F1, Youden's J, or a cost matrix { fp, fn }.
export function bestThreshold(yTrue, scores, { criterion = "f1", cost = { fp: 1, fn: 1 } } = {}) {
  const candidates = [...new Set(Array.from(scores))].sort((a, b) => a - b);
  const grid =
    candidates.length > 400
      ? Array.from(
          { length: 400 },
          (_, i) => candidates[Math.floor((i * (candidates.length - 1)) / 399)],
        )
      : candidates;
  let best = null;
  let bestScore = -Infinity;
  for (const th of grid) {
    const m = binaryAtThreshold(yTrue, scores, th);
    const score =
      criterion === "youden"
        ? m.recall + m.specificity - 1
        : criterion === "cost"
          ? -(m.fp * cost.fp + m.fn * cost.fn)
          : m.f1;
    if (score > bestScore) {
      bestScore = score;
      best = { ...m, criterion, score };
    }
  }
  return best;
}

export function logLoss(yTrue, proba, eps = 1e-15) {
  let s = 0;
  for (let i = 0; i < yTrue.length; i++)
    s -= Math.log(Math.min(1 - eps, Math.max(eps, proba[i][yTrue[i]])));
  return s / yTrue.length;
}

export function brierScore(yTrue, proba) {
  let s = 0;
  for (let i = 0; i < yTrue.length; i++) {
    for (let k = 0; k < proba[i].length; k++) s += (proba[i][k] - (yTrue[i] === k ? 1 : 0)) ** 2;
  }
  return s / yTrue.length;
}

// Macro one-vs-rest ROC-AUC for K classes (falls back to the binary case when K = 2).
export function aucMulticlass(yTrue, proba) {
  const K = proba[0].length;
  if (K === 2)
    return aucRoc(
      yTrue,
      proba.map((p) => p[1]),
    );
  const aucs = [];
  for (let k = 0; k < K; k++) {
    const a = aucRoc(
      yTrue.map((v) => (v === k ? 1 : 0)),
      proba.map((p) => p[k]),
    );
    if (Number.isFinite(a)) aucs.push(a);
  }
  return aucs.length ? mean(aucs) : NaN;
}

export function topKAccuracy(yTrue, proba, k = 3) {
  let ok = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const order = argsort(proba[i], true).slice(0, k);
    if (order.includes(yTrue[i])) ok++;
  }
  return ok / yTrue.length;
}

// Reliability diagram data and expected / maximum calibration error for the predicted-class confidence.
export function calibration(yTrue, proba, bins = 10) {
  const conf = proba.map((p) => Math.max(...p));
  const hit = proba.map((p, i) => (argmax(p) === yTrue[i] ? 1 : 0));
  const out = Array.from({ length: bins }, (_, b) => ({
    lo: b / bins,
    hi: (b + 1) / bins,
    n: 0,
    confidence: 0,
    accuracy: 0,
  }));
  for (let i = 0; i < conf.length; i++) {
    const b = Math.min(bins - 1, Math.floor(conf[i] * bins));
    out[b].n++;
    out[b].confidence += conf[i];
    out[b].accuracy += hit[i];
  }
  let ece = 0;
  let mce = 0;
  for (const b of out) {
    if (!b.n) continue;
    b.confidence /= b.n;
    b.accuracy /= b.n;
    const gap = Math.abs(b.accuracy - b.confidence);
    ece += (b.n / conf.length) * gap;
    mce = Math.max(mce, gap);
  }
  return { bins: out, ece, mce };
}

// ---------------------------------------------------------------------------------------------
// Regression
// ---------------------------------------------------------------------------------------------
export const mse = (y, p) => {
  let s = 0;
  for (let i = 0; i < y.length; i++) s += (y[i] - p[i]) ** 2;
  return s / y.length;
};
export const rmse = (y, p) => Math.sqrt(mse(y, p));
export const mae = (y, p) => {
  let s = 0;
  for (let i = 0; i < y.length; i++) s += Math.abs(y[i] - p[i]);
  return s / y.length;
};
export const medianAE = (y, p) => median(Array.from(y, (v, i) => Math.abs(v - p[i])));
export const maxError = (y, p) => Math.max(...Array.from(y, (v, i) => Math.abs(v - p[i])));

export function r2(y, p) {
  const m = mean(y);
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < y.length; i++) {
    ssRes += (y[i] - p[i]) ** 2;
    ssTot += (y[i] - m) ** 2;
  }
  return ssTot === 0 ? (ssRes === 0 ? 1 : 0) : 1 - ssRes / ssTot;
}

export const adjustedR2 = (y, p, features) =>
  1 - ((1 - r2(y, p)) * (y.length - 1)) / Math.max(1, y.length - features - 1);

export function explainedVariance(y, p) {
  const res = Array.from(y, (v, i) => v - p[i]);
  const vy = std(y, 0) ** 2;
  return vy === 0 ? 0 : 1 - std(res, 0) ** 2 / vy;
}

export function mape(y, p) {
  let s = 0;
  let n = 0;
  for (let i = 0; i < y.length; i++)
    if (y[i] !== 0) {
      s += Math.abs((y[i] - p[i]) / y[i]);
      n++;
    }
  return n ? s / n : NaN;
}

export function smape(y, p) {
  let s = 0;
  for (let i = 0; i < y.length; i++) {
    const d = Math.abs(y[i]) + Math.abs(p[i]);
    s += d === 0 ? 0 : (2 * Math.abs(y[i] - p[i])) / d;
  }
  return s / y.length;
}

export function msle(y, p) {
  let s = 0;
  for (let i = 0; i < y.length; i++)
    s += (Math.log1p(Math.max(0, y[i])) - Math.log1p(Math.max(0, p[i]))) ** 2;
  return s / y.length;
}

export function pinball(y, p, tau) {
  let s = 0;
  for (let i = 0; i < y.length; i++) {
    const d = y[i] - p[i];
    s += d >= 0 ? tau * d : (tau - 1) * d;
  }
  return s / y.length;
}

// Fraction of observations inside [lower, upper] prediction intervals.
export function intervalCoverage(y, lower, upper) {
  let ok = 0;
  for (let i = 0; i < y.length; i++) if (y[i] >= lower[i] && y[i] <= upper[i]) ok++;
  return ok / y.length;
}

export function residualDiagnostics(y, p) {
  const res = Array.from(y, (v, i) => v - p[i]);
  const n = res.length;
  const m = mean(res);
  const s = std(res, 0);
  let skew = 0;
  let kurt = 0;
  for (const r of res) {
    skew += ((r - m) / (s || 1)) ** 3;
    kurt += ((r - m) / (s || 1)) ** 4;
  }
  skew /= n;
  kurt = kurt / n - 3;
  const jb = (n / 6) * (skew * skew + (kurt * kurt) / 4);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    den += res[i] * res[i];
    if (i) num += (res[i] - res[i - 1]) ** 2;
  }
  return {
    mean: m,
    std: s,
    skew,
    excessKurtosis: kurt,
    jarqueBera: jb,
    normalityP: chi2sf(jb, 2),
    durbinWatson: den ? num / den : NaN,
    q05: quantile(res, 0.05),
    q95: quantile(res, 0.95),
  };
}

export function regressionReport(y, p, features = 0) {
  return {
    n: y.length,
    rmse: rmse(y, p),
    mae: mae(y, p),
    r2: r2(y, p),
    medianAE: medianAE(y, p),
    maxError: maxError(y, p),
    mape: mape(y, p),
    smape: smape(y, p),
    explainedVariance: explainedVariance(y, p),
    adjustedR2: features ? adjustedR2(y, p, features) : null,
    residuals: residualDiagnostics(y, p),
  };
}

// ---------------------------------------------------------------------------------------------
// Clustering
// ---------------------------------------------------------------------------------------------
// Mean silhouette coefficient (sampled when n is large so that it stays O(cap^2)).
export function silhouette(X, labels, { cap = 1500, rng = new Rng("silhouette") } = {}) {
  let idx = Array.from({ length: X.length }, (_, i) => i);
  if (idx.length > cap) idx = rng.sample(X.length, cap);
  const clusters = new Map();
  for (const i of idx) {
    if (labels[i] < 0) continue;
    if (!clusters.has(labels[i])) clusters.set(labels[i], []);
    clusters.get(labels[i]).push(i);
  }
  if (clusters.size < 2) return { mean: 0, perPoint: [], perCluster: {} };
  const perPoint = [];
  const sums = new Map();
  for (const i of idx) {
    if (labels[i] < 0) continue;
    const own = clusters.get(labels[i]);
    let a = 0;
    for (const j of own) if (j !== i) a += Math.sqrt(sqDist(X[i], X[j]));
    a = own.length > 1 ? a / (own.length - 1) : 0;
    let b = Infinity;
    for (const [c, members] of clusters) {
      if (c === labels[i]) continue;
      let d = 0;
      for (const j of members) d += Math.sqrt(sqDist(X[i], X[j]));
      b = Math.min(b, d / members.length);
    }
    const s = own.length > 1 ? (b - a) / Math.max(a, b) : 0;
    perPoint.push(s);
    sums.set(labels[i], [...(sums.get(labels[i]) || []), s]);
  }
  const perCluster = {};
  for (const [c, v] of sums) perCluster[c] = mean(v);
  return { mean: mean(perPoint), perPoint, perCluster };
}

function clusterCentroids(X, labels) {
  const groups = new Map();
  X.forEach((r, i) => {
    if (labels[i] >= 0) {
      if (!groups.has(labels[i])) groups.set(labels[i], []);
      groups.get(labels[i]).push(r);
    }
  });
  const out = new Map();
  for (const [c, rows] of groups) {
    const mu = new Float64Array(X[0].length);
    for (const r of rows) for (let j = 0; j < mu.length; j++) mu[j] += r[j] / rows.length;
    out.set(c, { mu, rows });
  }
  return out;
}

export function daviesBouldin(X, labels) {
  const cen = clusterCentroids(X, labels);
  const ids = [...cen.keys()];
  if (ids.length < 2) return NaN;
  const scatter = new Map(
    ids.map((c) => [c, mean(cen.get(c).rows.map((r) => Math.sqrt(sqDist(r, cen.get(c).mu))))]),
  );
  let total = 0;
  for (const i of ids) {
    let worst = 0;
    for (const j of ids)
      if (i !== j)
        worst = Math.max(
          worst,
          (scatter.get(i) + scatter.get(j)) / Math.sqrt(sqDist(cen.get(i).mu, cen.get(j).mu)),
        );
    total += worst;
  }
  return total / ids.length;
}

export function calinskiHarabasz(X, labels) {
  const cen = clusterCentroids(X, labels);
  const k = cen.size;
  const n = [...cen.values()].reduce((s, c) => s + c.rows.length, 0);
  if (k < 2 || n <= k) return NaN;
  const grand = new Float64Array(X[0].length);
  for (const { rows } of cen.values())
    for (const r of rows) for (let j = 0; j < grand.length; j++) grand[j] += r[j] / n;
  let between = 0;
  let within = 0;
  for (const { mu, rows } of cen.values()) {
    between += rows.length * sqDist(mu, grand);
    for (const r of rows) within += sqDist(r, mu);
  }
  return between / (k - 1) / (within / (n - k) || 1e-300);
}

function contingency(a, b) {
  const ua = uniqueSorted(a);
  const ub = uniqueSorted(b);
  const ia = new Map(ua.map((v, i) => [v, i]));
  const ib = new Map(ub.map((v, i) => [v, i]));
  const table = ua.map(() => new Array(ub.length).fill(0));
  for (let i = 0; i < a.length; i++) table[ia.get(a[i])][ib.get(b[i])]++;
  return table;
}

const choose2 = (n) => (n * (n - 1)) / 2;

export function adjustedRand(a, b) {
  const t = contingency(a, b);
  const rows = t.map((r) => r.reduce((p, q) => p + q, 0));
  const cols = t[0].map((_, j) => t.reduce((s, r) => s + r[j], 0));
  const sumCells = t.reduce((s, r) => s + r.reduce((p, q) => p + choose2(q), 0), 0);
  const sumRows = rows.reduce((s, v) => s + choose2(v), 0);
  const sumCols = cols.reduce((s, v) => s + choose2(v), 0);
  const expected = (sumRows * sumCols) / choose2(a.length);
  const maxIdx = (sumRows + sumCols) / 2;
  return maxIdx === expected ? 1 : (sumCells - expected) / (maxIdx - expected);
}

const entropyOf = (counts, n) =>
  counts.reduce((s, c) => (c ? s - (c / n) * Math.log(c / n) : s), 0);

export function normalizedMutualInfo(a, b) {
  const t = contingency(a, b);
  const n = a.length;
  const rows = t.map((r) => r.reduce((p, q) => p + q, 0));
  const cols = t[0].map((_, j) => t.reduce((s, r) => s + r[j], 0));
  let mi = 0;
  for (let i = 0; i < t.length; i++)
    for (let j = 0; j < t[i].length; j++)
      if (t[i][j]) mi += (t[i][j] / n) * Math.log((t[i][j] * n) / (rows[i] * cols[j]));
  const ha = entropyOf(rows, n);
  const hb = entropyOf(cols, n);
  return ha + hb === 0 ? 1 : (2 * mi) / (ha + hb);
}

export function purity(truth, labels) {
  const t = contingency(labels, truth);
  return t.reduce((s, r) => s + Math.max(...r), 0) / truth.length;
}

// ---------------------------------------------------------------------------------------------
// Uncertainty on a metric, and ranking
// ---------------------------------------------------------------------------------------------
export function bootstrapCI(
  metricFn,
  yTrue,
  pred,
  { iterations = 300, alpha = 0.05, rng = new Rng("bootstrap") } = {},
) {
  const n = yTrue.length;
  const vals = [];
  for (let b = 0; b < iterations; b++) {
    const idx = rng.bootstrap(n);
    const yt = Array.from(idx, (i) => yTrue[i]);
    const pp = Array.from(idx, (i) => pred[i]);
    const v = metricFn(yt, pp);
    if (Number.isFinite(v)) vals.push(v);
  }
  return {
    estimate: metricFn(yTrue, pred),
    lower: quantile(vals, alpha / 2),
    upper: quantile(vals, 1 - alpha / 2),
    iterations: vals.length,
  };
}

export function ndcgAtK(relevance, scores, k = 10) {
  const order = argsort(scores, true).slice(0, k);
  const dcg = order.reduce((s, i, r) => s + (2 ** relevance[i] - 1) / Math.log2(r + 2), 0);
  const ideal = argsort(relevance, true)
    .slice(0, k)
    .reduce((s, i, r) => s + (2 ** relevance[i] - 1) / Math.log2(r + 2), 0);
  return ideal ? dcg / ideal : 0;
}

// ---------------------------------------------------------------------------------------------
// Named metric registry used by cross-validation, search and AutoML
// ---------------------------------------------------------------------------------------------
export const METRICS = {
  accuracy: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => accuracy(y, p.label),
  },
  balanced_accuracy: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => classificationReport(y, p.label, p.labels).balancedAccuracy,
  },
  f1_macro: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => classificationReport(y, p.label, p.labels).macro.f1,
  },
  f1_weighted: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => classificationReport(y, p.label, p.labels).weighted.f1,
  },
  f1_micro: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => classificationReport(y, p.label, p.labels).micro.f1,
  },
  precision_macro: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => classificationReport(y, p.label, p.labels).macro.precision,
  },
  recall_macro: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => classificationReport(y, p.label, p.labels).macro.recall,
  },
  mcc: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => classificationReport(y, p.label, p.labels).mcc,
  },
  kappa: {
    task: "classification",
    higher: true,
    needs: "label",
    fn: (y, p) => classificationReport(y, p.label, p.labels).kappa,
  },
  roc_auc: {
    task: "classification",
    higher: true,
    needs: "proba",
    fn: (y, p) => aucMulticlass(y, p.proba),
  },
  average_precision: {
    task: "classification",
    higher: true,
    needs: "proba",
    fn: (y, p) =>
      averagePrecision(
        y,
        p.proba.map((r) => r[1]),
      ),
  },
  log_loss: {
    task: "classification",
    higher: false,
    needs: "proba",
    fn: (y, p) => logLoss(y, p.proba),
  },
  brier: {
    task: "classification",
    higher: false,
    needs: "proba",
    fn: (y, p) => brierScore(y, p.proba),
  },
  rmse: { task: "regression", higher: false, needs: "value", fn: (y, p) => rmse(y, p.value) },
  mae: { task: "regression", higher: false, needs: "value", fn: (y, p) => mae(y, p.value) },
  r2: { task: "regression", higher: true, needs: "value", fn: (y, p) => r2(y, p.value) },
  medae: { task: "regression", higher: false, needs: "value", fn: (y, p) => medianAE(y, p.value) },
  mape: { task: "regression", higher: false, needs: "value", fn: (y, p) => mape(y, p.value) },
  smape: { task: "regression", higher: false, needs: "value", fn: (y, p) => smape(y, p.value) },
};

export const defaultMetric = (task) => (task === "regression" ? "rmse" : "f1_macro");
export const metricsFor = (task) => Object.keys(METRICS).filter((m) => METRICS[m].task === task);

// pred = { label, proba, value, labels }. Returns the metric value, or NaN when the prediction lacks what the metric needs.
export function score(metric, yTrue, pred) {
  const m = METRICS[metric];
  if (!m)
    throw new Error(
      `Unknown metric "${metric}". Choose one of: ${Object.keys(METRICS).join(", ")}`,
    );
  if (m.needs === "proba" && !pred.proba) return NaN;
  if (m.needs === "proba" && metric === "average_precision" && pred.proba[0].length !== 2)
    return NaN;
  return m.fn(yTrue, pred);
}

export const isHigherBetter = (metric) => METRICS[metric]?.higher ?? true;

// Signed score where larger is always better (used by search procedures that maximise).
export const oriented = (metric, value) => (isHigherBetter(metric) ? value : -value);

export const summarize = (values) => ({
  mean: mean(values),
  std: std(values),
  min: Math.min(...values),
  max: Math.max(...values),
  n: values.length,
});
export const roundObject = (o, d = 4) =>
  JSON.parse(JSON.stringify(o, (k, v) => (typeof v === "number" ? round(v, d) : v)));
