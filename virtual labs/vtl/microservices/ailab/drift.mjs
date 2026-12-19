// Data and concept drift. Batch comparisons (PSI, Kolmogorov-Smirnov, chi-square, Jensen-Shannon, Wasserstein,
// Welch t and variance tests), a classifier two-sample test for multivariate drift, streaming change detectors
// (Page-Hinkley, DDM, ADWIN-style adaptive windowing, EWMA) and a monitor that keeps a rolling window of served
// inputs and compares it with the training baseline stored in the model's design plan.
import { mean, std, variance, quantile, quantileSorted, round } from "./linalg.mjs";
import { ksSurvival, tTwoSided, fsf, chi2sf } from "./special.mjs";
import { RandomForest } from "./trees.mjs";
import { aucRoc } from "./metrics.mjs";
import { Rng } from "./rng.mjs";
import { DataError } from "./dataset.mjs";

// ---------------------------------------------------------------------------------------------
// Numeric distribution tests
// ---------------------------------------------------------------------------------------------
export function psiNumeric(ref, cur, bins = 10) {
  const sorted = Float64Array.from(ref).sort();
  const edges = Array.from({ length: bins - 1 }, (_, i) => quantileSorted(sorted, (i + 1) / bins));
  const unique = [...new Set(edges)];
  const bucket = (v) => {
    let b = 0;
    while (b < unique.length && v > unique[b]) b++;
    return b;
  };
  const nb = unique.length + 1;
  const a = new Array(nb).fill(0);
  const b = new Array(nb).fill(0);
  for (const v of ref) a[bucket(v)]++;
  for (const v of cur) b[bucket(v)]++;
  return psiFromCounts(a, b);
}

export function psiFromCounts(refCounts, curCounts) {
  const ra = refCounts.reduce((s, v) => s + v, 0) || 1;
  const rb = curCounts.reduce((s, v) => s + v, 0) || 1;
  let psi = 0;
  const detail = [];
  refCounts.forEach((c, i) => {
    const p = Math.max(c / ra, 1e-4);
    const q = Math.max(curCounts[i] / rb, 1e-4);
    const term = (q - p) * Math.log(q / p);
    psi += term;
    detail.push({ bucket: i, expected: p, actual: q, contribution: term });
  });
  return { psi, detail };
}

export function ksTest(a, b) {
  const x = Float64Array.from(a).sort();
  const y = Float64Array.from(b).sort();
  let i = 0;
  let j = 0;
  let d = 0;
  while (i < x.length && j < y.length) {
    const v = Math.min(x[i], y[j]);
    while (i < x.length && x[i] <= v) i++;
    while (j < y.length && y[j] <= v) j++;
    d = Math.max(d, Math.abs(i / x.length - j / y.length));
  }
  const en = Math.sqrt((x.length * y.length) / (x.length + y.length));
  return { statistic: d, p: ksSurvival((en + 0.12 + 0.11 / en) * d) };
}

export function wasserstein1(a, b) {
  const x = Float64Array.from(a).sort();
  const y = Float64Array.from(b).sort();
  const n = 200;
  let s = 0;
  for (let k = 0; k < n; k++) {
    const p = (k + 0.5) / n;
    s += Math.abs(quantileSorted(x, p) - quantileSorted(y, p)) / n;
  }
  return s;
}

export function jensenShannon(p, q) {
  const sp = p.reduce((s, v) => s + v, 0) || 1;
  const sq = q.reduce((s, v) => s + v, 0) || 1;
  let js = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i] / sp;
    const b = q[i] / sq;
    const m = (a + b) / 2;
    if (a > 0) js += 0.5 * a * Math.log2(a / m);
    if (b > 0) js += 0.5 * b * Math.log2(b / m);
  }
  return js;
}

export function welchT(a, b) {
  const ma = mean(a);
  const mb = mean(b);
  const va = variance(a);
  const vb = variance(b);
  const se = Math.sqrt(va / a.length + vb / b.length);
  if (!se) return { t: 0, p: 1 };
  const t = (ma - mb) / se;
  const df =
    (va / a.length + vb / b.length) ** 2 /
    ((va / a.length) ** 2 / (a.length - 1) + (vb / b.length) ** 2 / (b.length - 1));
  return { t, df, p: tTwoSided(t, df) };
}

export function varianceRatioTest(a, b) {
  const va = variance(a);
  const vb = variance(b);
  if (!va || !vb) return { ratio: 1, p: 1 };
  const F = va / vb;
  const tail = fsf(
    F >= 1 ? F : 1 / F,
    F >= 1 ? a.length - 1 : b.length - 1,
    F >= 1 ? b.length - 1 : a.length - 1,
  );
  return { ratio: F, p: Math.min(1, 2 * tail) };
}

export function chiSquareCategorical(refCounts, curCounts) {
  const keys = [...new Set([...Object.keys(refCounts), ...Object.keys(curCounts)])];
  const nr = keys.reduce((s, k) => s + (refCounts[k] || 0), 0);
  const nc = keys.reduce((s, k) => s + (curCounts[k] || 0), 0);
  let chi = 0;
  let df = -1;
  for (const k of keys) {
    const a = refCounts[k] || 0;
    const b = curCounts[k] || 0;
    const tot = a + b;
    if (!tot) continue;
    const ea = (tot * nr) / (nr + nc);
    const eb = (tot * nc) / (nr + nc);
    chi += (a - ea) ** 2 / ea + (b - eb) ** 2 / eb;
    df++;
  }
  return { statistic: chi, df: Math.max(1, df), p: chi2sf(chi, Math.max(1, df)) };
}

const verdictOf = (psi, p) =>
  psi >= 0.25 || p < 1e-4 ? "significant" : psi >= 0.1 || p < 0.01 ? "moderate" : "none";

// Compare two raw frames / matrices column by column. columns: [{ name, type }].
export function featureDrift(refCols, curCols, columns) {
  const out = columns.map(({ name, type }) => {
    const r = refCols[name];
    const c = curCols[name];
    if (type === "numeric") {
      const a = r.filter((v) => v !== null && Number.isFinite(v));
      const b = c.filter((v) => v !== null && Number.isFinite(v));
      if (a.length < 5 || b.length < 5)
        return { feature: name, type, verdict: "insufficient data", n: [a.length, b.length] };
      const { psi } = psiNumeric(a, b);
      const ks = ksTest(a, b);
      const t = welchT(a, b);
      const sd = std(a) || 1;
      return {
        feature: name,
        type,
        psi,
        ks: ks.statistic,
        ksP: ks.p,
        meanShiftSd: (mean(b) - mean(a)) / sd,
        welchP: t.p,
        varianceRatio: varianceRatioTest(a, b).ratio,
        wasserstein: wasserstein1(a, b),
        missingRef: 1 - a.length / r.length,
        missingCur: 1 - b.length / c.length,
        verdict: verdictOf(psi, ks.p),
        n: [a.length, b.length],
      };
    }
    const count = (arr) => {
      const o = {};
      for (const v of arr) {
        const k = v === null ? "∅" : String(v);
        o[k] = (o[k] || 0) + 1;
      }
      return o;
    };
    const ca = count(r);
    const cb = count(c);
    const keys = [...new Set([...Object.keys(ca), ...Object.keys(cb)])];
    const { psi } = psiFromCounts(
      keys.map((k) => ca[k] || 0),
      keys.map((k) => cb[k] || 0),
    );
    const chi = chiSquareCategorical(ca, cb);
    const newCats = keys.filter((k) => !(k in ca));
    return {
      feature: name,
      type,
      psi,
      chi2: chi.statistic,
      chi2P: chi.p,
      js: jensenShannon(
        keys.map((k) => ca[k] || 0),
        keys.map((k) => cb[k] || 0),
      ),
      newCategories: newCats,
      verdict: newCats.length && psi > 0.1 ? "significant" : verdictOf(psi, chi.p),
      n: [r.length, c.length],
    };
  });
  const rank = { significant: 2, moderate: 1, none: 0, "insufficient data": 0 };
  return {
    features: out.sort((x, y) => rank[y.verdict] - rank[x.verdict] || (y.psi ?? 0) - (x.psi ?? 0)),
    drifted: out.filter((f) => f.verdict === "significant").length,
    moderate: out.filter((f) => f.verdict === "moderate").length,
  };
}

// Classifier two-sample test: if a model can tell reference rows from current rows, the joint distribution moved.
export function domainClassifierDrift(
  refX,
  curX,
  { featureNames = null, seed = "domain", maxRows = 1500 } = {},
) {
  const rng = new Rng(seed);
  const take = (X) => (X.length > maxRows ? rng.sample(X.length, maxRows).map((i) => X[i]) : X);
  const a = take(refX);
  const b = take(curX);
  const X = [...a, ...b];
  const y = Int32Array.from([...a.map(() => 0), ...b.map(() => 1)]);
  const perm = rng.permutation(X.length);
  const half = Math.floor(X.length / 2);
  const trainIdx = Array.from(perm.subarray(0, half));
  const testIdx = Array.from(perm.subarray(half));
  const forest = new RandomForest({
    task: "classification",
    nTrees: 60,
    maxDepth: 5,
    minSamplesLeaf: Math.max(8, Math.floor(trainIdx.length / 40)),
    maxFeatures: "sqrt",
    seed,
  }).fit(
    trainIdx.map((i) => X[i]),
    Int32Array.from(trainIdx, (i) => y[i]),
    { nClasses: 2 },
  );
  const proba = forest.predictProba(testIdx.map((i) => X[i])).map((p) => p[1]);
  const auc = aucRoc(
    testIdx.map((i) => y[i]),
    proba,
  );
  const imp = forest.featureImportance();
  return {
    auc,
    verdict: auc >= 0.8 ? "significant" : auc >= 0.65 ? "moderate" : "none",
    drivers: imp
      .map((v, j) => ({ feature: featureNames?.[j] || `x${j}`, importance: v }))
      .sort((p, q) => q.importance - p.importance)
      .slice(0, 8),
    note: "AUC 0.5 means reference and current rows are indistinguishable; values near 1 mean the data moved.",
  };
}

// ---------------------------------------------------------------------------------------------
// Streaming detectors
// ---------------------------------------------------------------------------------------------
export class PageHinkley {
  constructor({ delta = 0.005, threshold = 50, alpha = 0.9999, minInstances = 30 } = {}) {
    Object.assign(this, { delta, threshold, alpha, minInstances });
    this.reset();
  }
  reset() {
    this.n = 0;
    this.mean = 0;
    this.sum = 0;
    this.min = 0;
    this.drifts = [];
  }
  update(x) {
    this.n++;
    this.mean += (x - this.mean) / this.n;
    this.sum = this.alpha * this.sum + (x - this.mean - this.delta);
    this.min = Math.min(this.min, this.sum);
    const drift = this.n >= this.minInstances && this.sum - this.min > this.threshold;
    if (drift) {
      this.drifts.push(this.n);
      const n = this.n;
      this.reset();
      this.n = 0;
      void n;
    }
    return { drift, warning: false, statistic: this.sum - this.min };
  }
}

// Drift Detection Method (Gama et al.) for a stream of 0/1 errors.
export class DDM {
  // Defaults are deliberately conservative: the textbook 30 / 2 / 3 settings raised a false alarm in over a third of
  // stationary 350-step streams in our simulations, which would flood a model's alert feed.
  constructor({ warningLevel = 2.5, driftLevel = 3.5, minInstances = 100 } = {}) {
    Object.assign(this, { warningLevel, driftLevel, minInstances });
    this.reset();
  }
  reset() {
    this.n = 0;
    this.p = 1;
    this.s = 0;
    this.pMin = Infinity;
    this.sMin = Infinity;
    this.psMin = Infinity;
  }
  update(error) {
    this.n++;
    this.p += (error - this.p) / this.n;
    this.s = Math.sqrt((this.p * (1 - this.p)) / this.n);
    if (this.n < this.minInstances) return { drift: false, warning: false, errorRate: this.p };
    if (this.p + this.s <= this.psMin) {
      this.pMin = this.p;
      this.sMin = this.s;
      this.psMin = this.p + this.s;
    }
    const drift = this.p + this.s > this.pMin + this.driftLevel * this.sMin;
    const warning = !drift && this.p + this.s > this.pMin + this.warningLevel * this.sMin;
    if (drift) this.reset();
    return { drift, warning, errorRate: this.p };
  }
}

// Adaptive windowing: keep a window of recent values and drop the older part when two sub-windows differ significantly.
export class ADWIN {
  constructor({ delta = 0.002, maxWindow = 600, minWindow = 20 } = {}) {
    Object.assign(this, { delta, maxWindow, minWindow });
    this.window = [];
  }
  update(x) {
    this.window.push(x);
    if (this.window.length > this.maxWindow) this.window.shift();
    const n = this.window.length;
    if (n < this.minWindow * 2) return { drift: false, width: n, mean: mean(this.window) };
    const prefix = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + this.window[i];
    const vr = variance(this.window) || 1e-12;
    const dd = Math.log(2 / this.delta);
    let cut = -1;
    for (let c = this.minWindow; c <= n - this.minWindow; c += 2) {
      const n0 = c;
      const n1 = n - c;
      const m = 1 / (1 / n0 + 1 / n1);
      const epsilon = Math.sqrt((2 / m) * vr * dd) + (2 / (3 * m)) * dd;
      if (Math.abs(prefix[c] / n0 - (prefix[n] - prefix[c]) / n1) > epsilon) cut = c;
    }
    if (cut > 0) {
      this.window = this.window.slice(cut);
      return { drift: true, width: this.window.length, mean: mean(this.window), cutAt: cut };
    }
    return { drift: false, width: n, mean: prefix[n] / n };
  }
}

// EWMA control chart on a monitored statistic.
export class EWMAChart {
  constructor({ lambda = 0.2, L = 3, warmup = 30 } = {}) {
    Object.assign(this, { lambda, L, warmup });
    this.n = 0;
    this.mu = 0;
    this.m2 = 0;
    this.z = null;
  }
  update(x) {
    this.n++;
    const d = x - this.mu;
    this.mu += d / this.n;
    this.m2 += d * (x - this.mu);
    this.z = this.z === null ? x : this.lambda * x + (1 - this.lambda) * this.z;
    if (this.n < this.warmup) return { drift: false, z: this.z };
    const sd = Math.sqrt(this.m2 / (this.n - 1)) || 1e-12;
    const limit =
      this.L *
      sd *
      Math.sqrt((this.lambda / (2 - this.lambda)) * (1 - (1 - this.lambda) ** (2 * this.n)));
    return { drift: Math.abs(this.z - this.mu) > limit, z: this.z, center: this.mu, limit };
  }
}

// ---------------------------------------------------------------------------------------------
// Serving monitor against the design-plan baseline
// ---------------------------------------------------------------------------------------------
export class DriftMonitor {
  constructor(plan, { window = 500, minRows = 50 } = {}) {
    this.plan = plan;
    this.window = window;
    this.minRows = minRows;
    this.rows = [];
    this.total = 0;
  }

  observe(records) {
    for (const r of records) {
      this.rows.push(r);
      if (this.rows.length > this.window) this.rows.shift();
      this.total++;
    }
  }

  check() {
    if (this.rows.length < this.minRows)
      return { ready: false, rows: this.rows.length, need: this.minRows };
    const results = [];
    const num = this.plan.baseline.numeric || {};
    for (const [name, b] of Object.entries(num)) {
      const vals = this.rows.map((r) => Number(r?.[name])).filter((v) => Number.isFinite(v));
      if (vals.length < this.minRows / 2) continue;
      const edges = b.edges;
      const nb = edges.length + 1;
      const cur = new Array(nb).fill(0);
      for (const v of vals) {
        let k = 0;
        while (k < edges.length && v > edges[k]) k++;
        cur[k]++;
      }
      const { psi } = psiFromCounts(
        new Array(nb).fill(1 / nb),
        cur.map((c) => c / vals.length),
      );
      const sd = b.std || 1;
      results.push({
        feature: name,
        type: "numeric",
        psi,
        meanShiftSd: (mean(vals) - b.mean) / sd,
        missingRate: 1 - vals.length / this.rows.length,
        baselineMissing: b.missingRate,
        verdict: verdictOf(psi, 1),
      });
    }
    for (const [name, b] of Object.entries(this.plan.baseline.categorical || {})) {
      const vals = this.rows
        .map((r) => r?.[name])
        .filter((v) => v !== undefined && v !== null && v !== "");
      if (vals.length < this.minRows / 2) continue;
      const cats = Object.keys(b.freq);
      const counts = {};
      for (const v of vals) counts[String(v)] = (counts[String(v)] || 0) + 1;
      const all = [...new Set([...cats, ...Object.keys(counts)])];
      const { psi } = psiFromCounts(
        all.map((k) => (b.freq[k] || 0) * 1000),
        all.map((k) => counts[k] || 0),
      );
      const unseen = Object.keys(counts).filter((k) => !(k in b.freq));
      results.push({
        feature: name,
        type: "categorical",
        psi,
        unseenCategories: unseen,
        unseenShare: unseen.reduce((s, k) => s + counts[k], 0) / vals.length,
        verdict: unseen.length && psi > 0.1 ? "significant" : verdictOf(psi, 1),
      });
    }
    results.sort((a, b) => b.psi - a.psi);
    const status = results.some((r) => r.verdict === "significant")
      ? "drifted"
      : results.some((r) => r.verdict === "moderate")
        ? "watch"
        : "stable";
    return {
      ready: true,
      rows: this.rows.length,
      totalSeen: this.total,
      status,
      features: results,
      topDrift: results.slice(0, 5).map((r) => r.feature),
    };
  }
}

export { quantile, round, DataError };
