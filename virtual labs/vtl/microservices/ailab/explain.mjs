// Model explanation, model-agnostic. Everything takes a prediction function f(X) -> numbers (the probability of one
// class, or the regression value), so it works for every estimator and for ensembles.
//   * permutation importance (with feature groups)         * partial dependence, ICE and H-statistic interactions
//   * Shapley values by permutation sampling (local + global) * LIME-style weighted local linear surrogate
//   * counterfactual search for the smallest change that flips a prediction
//   * global surrogate tree with fidelity                    * Platt / isotonic probability calibration
import { Rng } from "./rng.mjs";
import { score, isHigherBetter, defaultMetric, calibration } from "./metrics.mjs";
import { DecisionTree } from "./trees.mjs";
import {
  colMeans,
  colStds,
  quantile,
  mean,
  std,
  solveSPD,
  gram,
  xty,
  argmax,
  round,
  sigmoid,
} from "./linalg.mjs";
import { fitPlatt } from "./svm.mjs";
import { DataError } from "./dataset.mjs";

export const probaFn =
  (est, classIdx = 1) =>
  (X) =>
    Array.from(est.predictProba(X), (p) => p[classIdx]);
export const valueFn = (est) => (X) => Array.from(est.predictValues(X));
export const predictorFor = (est, task, classIdx = 1) =>
  task === "classification" ? probaFn(est, classIdx) : valueFn(est);

// ---------------------------------------------------------------------------------------------
// Permutation importance
// ---------------------------------------------------------------------------------------------
export function permutationImportance(
  est,
  data,
  {
    metric = null,
    repeats = 5,
    seed = "perm",
    featureNames = null,
    groups = null,
    maxRows = 2000,
    onFeature = null,
  } = {},
) {
  const m = metric || defaultMetric(data.task);
  const higher = isHigherBetter(m);
  const rng = new Rng(seed);
  let idx = Array.from({ length: data.X.length }, (_, i) => i);
  if (idx.length > maxRows) idx = rng.sample(data.X.length, maxRows);
  const X = idx.map((i) => data.X[i]);
  const y = idx.map((i) => data.y[i]);
  const evalScore = (rows) => score(m, y, est.evaluate(rows, data.labels));
  const base = evalScore(X);
  const d = X[0].length;
  const units = groups
    ? Object.entries(groups)
    : Array.from({ length: d }, (_, j) => [featureNames?.[j] || `x${j}`, [j]]);
  const out = units
    .map(([name, cols], u) => {
      const drops = [];
      for (let r = 0; r < repeats; r++) {
        const perm = rng.fork(`${u}/${r}`).permutation(X.length);
        const shuffled = X.map((row, i) => {
          const copy = Float64Array.from(row);
          for (const c of cols) copy[c] = X[perm[i]][c];
          return copy;
        });
        const s = evalScore(shuffled);
        drops.push(higher ? base - s : s - base);
      }
      onFeature?.({ feature: name, done: u + 1, of: units.length });
      return {
        feature: name,
        columns: cols,
        importance: mean(drops),
        std: std(drops),
        significant: mean(drops) > (2 * std(drops)) / Math.sqrt(repeats),
      };
    })
    .sort((a, b) => b.importance - a.importance);
  return { metric: m, baseline: base, importances: out, rows: X.length, repeats };
}

// ---------------------------------------------------------------------------------------------
// Partial dependence / ICE / interactions
// ---------------------------------------------------------------------------------------------
function featureGrid(X, j, points, lo = 0.05, hi = 0.95) {
  const col = Float64Array.from(X, (r) => r[j]).sort();
  const distinct = [...new Set(col)];
  if (distinct.length <= points) return distinct;
  return Array.from({ length: points }, (_, k) =>
    quantile(col, lo + ((hi - lo) * k) / (points - 1)),
  );
}

export function partialDependence(
  f,
  X,
  j,
  { points = 20, iceCurves = 25, seed = "pd", maxRows = 400 } = {},
) {
  const rng = new Rng(seed);
  let rows = X;
  if (rows.length > maxRows) rows = rng.sample(X.length, maxRows).map((i) => X[i]);
  const grid = featureGrid(X, j, points);
  const curves = rows.map(() => new Float64Array(grid.length));
  grid.forEach((g, gi) => {
    const mod = rows.map((r) => {
      const c = Float64Array.from(r);
      c[j] = g;
      return c;
    });
    const preds = f(mod);
    preds.forEach((p, i) => {
      curves[i][gi] = p;
    });
  });
  const pd = Array.from(grid, (_, gi) => mean(curves.map((c) => c[gi])));
  const spread = Array.from(grid, (_, gi) => std(curves.map((c) => c[gi])));
  const ice = rng
    .sample(rows.length, Math.min(iceCurves, rows.length))
    .map((i) => Array.from(curves[i]));
  const effect = Math.max(...pd) - Math.min(...pd);
  // Heterogeneity: how much ICE curves disagree with the average (a hint of interactions).
  const heterogeneity = mean(spread) / (effect || 1);
  return { feature: j, grid, pd, pdStd: spread, ice, effectRange: effect, heterogeneity };
}

export function partialDependence2D(f, X, i, j, { points = 10, maxRows = 200, seed = "pd2" } = {}) {
  const rng = new Rng(seed);
  const rows = X.length > maxRows ? rng.sample(X.length, maxRows).map((k) => X[k]) : X;
  const gi = featureGrid(X, i, points);
  const gj = featureGrid(X, j, points);
  const surface = gi.map((a) =>
    gj.map((b) =>
      mean(
        f(
          rows.map((r) => {
            const c = Float64Array.from(r);
            c[i] = a;
            c[j] = b;
            return c;
          }),
        ),
      ),
    ),
  );
  return { features: [i, j], gridA: gi, gridB: gj, surface };
}

// Friedman's H statistic for the interaction between two features (0 = purely additive, 1 = purely interactive).
export function interactionH(f, X, i, j, { rows = 60, points = 8, seed = "h" } = {}) {
  const rng = new Rng(seed);
  const sample = X.length > rows ? rng.sample(X.length, rows).map((k) => X[k]) : X;
  const pdAt = (cols, vals) =>
    mean(
      f(
        sample.map((r) => {
          const c = Float64Array.from(r);
          cols.forEach((col, k) => {
            c[col] = vals[k];
          });
          return c;
        }),
      ),
    );
  const pts =
    sample.length > points ? rng.sample(sample.length, points).map((k) => sample[k]) : sample;
  const pij = pts.map((r) => pdAt([i, j], [r[i], r[j]]));
  const pi = pts.map((r) => pdAt([i], [r[i]]));
  const pj = pts.map((r) => pdAt([j], [r[j]]));
  const c = (arr) => {
    const m = mean(arr);
    return arr.map((v) => v - m);
  };
  const a = c(pij);
  const b = c(pi);
  const g = c(pj);
  let num = 0;
  let den = 0;
  a.forEach((v, k) => {
    num += (v - b[k] - g[k]) ** 2;
    den += v * v;
  });
  return den ? Math.sqrt(num / den) : 0;
}

// ---------------------------------------------------------------------------------------------
// Shapley values by permutation sampling (Strumbelj & Kononenko)
// ---------------------------------------------------------------------------------------------
export function shapleyValues(f, x, background, { samples = 100, seed = "shap" } = {}) {
  const d = x.length;
  const rng = new Rng(seed);
  const phi = new Float64Array(d);
  const full = f([x])[0];
  const batchA = [];
  const batchB = [];
  const feat = [];
  const drawn = [];
  for (let s = 0; s < samples; s++) {
    const order = rng.permutation(d);
    const bg = background[rng.int(0, background.length - 1)];
    drawn.push(bg);
    const cur = Float64Array.from(bg);
    for (let k = 0; k < d; k++) {
      const j = order[k];
      batchB.push(Float64Array.from(cur));
      cur[j] = x[j];
      batchA.push(Float64Array.from(cur));
      feat.push(j);
    }
  }
  const pa = f(batchA);
  const pb = f(batchB);
  for (let t = 0; t < feat.length; t++) phi[feat[t]] += (pa[t] - pb[t]) / samples;
  // Each permutation walks from one background row to x, so the attributions sum exactly to f(x) minus the mean
  // prediction of the background rows that were actually drawn. That mean is the base value.
  const baseValue = mean(f(drawn));
  const sumPhi = phi.reduce((s, v) => s + v, 0);
  return {
    values: Array.from(phi),
    baseValue,
    prediction: full,
    additivityGap: Math.abs(baseValue + sumPhi - full),
    samples,
  };
}

export function globalShap(
  f,
  X,
  {
    rows = 50,
    samples = 40,
    background = null,
    seed = "gshap",
    featureNames = null,
    onRow = null,
  } = {},
) {
  const rng = new Rng(seed);
  const pick = X.length > rows ? rng.sample(X.length, rows).map((i) => X[i]) : X;
  const bg = background || (X.length > 100 ? rng.sample(X.length, 100).map((i) => X[i]) : X);
  const d = X[0].length;
  const acc = new Float64Array(d);
  const signed = new Float64Array(d);
  const perRow = [];
  pick.forEach((x, i) => {
    const r = shapleyValues(f, x, bg, { samples, seed: `${seed}/${i}` });
    r.values.forEach((v, j) => {
      acc[j] += Math.abs(v) / pick.length;
      signed[j] += v / pick.length;
    });
    perRow.push(r.values);
    onRow?.({ done: i + 1, of: pick.length });
  });
  const ranking = Array.from({ length: d }, (_, j) => ({
    feature: featureNames?.[j] || `x${j}`,
    index: j,
    meanAbs: acc[j],
    meanSigned: signed[j],
  })).sort((a, b) => b.meanAbs - a.meanAbs);
  return { ranking, rows: pick.length, perRow };
}

// ---------------------------------------------------------------------------------------------
// LIME-style local surrogate
// ---------------------------------------------------------------------------------------------
export function limeExplain(
  f,
  x,
  X,
  {
    samples = 600,
    kernelWidth = null,
    topK = 8,
    seed = "lime",
    featureNames = null,
    ridge = 1,
  } = {},
) {
  const rng = new Rng(seed);
  const d = x.length;
  const sd = colStds(X);
  const width = kernelWidth || 0.75 * Math.sqrt(d);
  const pts = [];
  const weights = [];
  for (let s = 0; s < samples; s++) {
    const p = Float64Array.from(x, (v, j) => v + rng.norm() * (sd[j] || 1));
    let dist = 0;
    for (let j = 0; j < d; j++) dist += ((p[j] - x[j]) / (sd[j] || 1)) ** 2;
    pts.push(p);
    weights.push(Math.exp(-dist / (width * width)));
  }
  const preds = f(pts);
  const design = pts.map((p) =>
    Float64Array.from([1, ...Array.from(p, (v, j) => (v - x[j]) / (sd[j] || 1))]),
  );
  const G = gram(design, weights);
  const b = xty(design, preds, weights);
  const { x: beta } = solveSPD(G, b, ridge * 1e-3);
  let ssRes = 0;
  let ssTot = 0;
  const wsum = weights.reduce((s, v) => s + v, 0);
  const wmean = preds.reduce((s, v, i) => s + v * weights[i], 0) / wsum;
  design.forEach((row, i) => {
    let fit = 0;
    for (let j = 0; j < row.length; j++) fit += beta[j] * row[j];
    ssRes += weights[i] * (preds[i] - fit) ** 2;
    ssTot += weights[i] * (preds[i] - wmean) ** 2;
  });
  const terms = Array.from({ length: d }, (_, j) => ({
    feature: featureNames?.[j] || `x${j}`,
    index: j,
    weight: beta[j + 1],
    value: x[j],
  })).sort((a, c) => Math.abs(c.weight) - Math.abs(a.weight));
  return {
    intercept: beta[0],
    terms: terms.slice(0, topK),
    localR2: ssTot ? 1 - ssRes / ssTot : 0,
    prediction: f([x])[0],
    samples,
  };
}

// ---------------------------------------------------------------------------------------------
// Counterfactuals
// ---------------------------------------------------------------------------------------------
// Find a sparse change to x that moves f(x) across `threshold` (direction: 'above' or 'below').
export function counterfactual(
  f,
  x,
  X,
  {
    threshold = 0.5,
    direction = "above",
    immutable = [],
    maxChanges = 3,
    candidatesPerFeature = 12,
    seed = "cf",
    featureNames = null,
    ranges = null,
  } = {},
) {
  const d = x.length;
  const sd = colStds(X);
  const start = f([x])[0];
  const wants = (p) => (direction === "above" ? p >= threshold : p < threshold);
  if (wants(start))
    return {
      found: true,
      changes: [],
      prediction: start,
      original: start,
      note: "The prediction already satisfies the target.",
    };
  const cur = Float64Array.from(x);
  const changed = new Set();
  const lock = new Set(immutable);
  const quant = (j) => {
    const col = Float64Array.from(X, (r) => r[j]).sort();
    return Array.from({ length: candidatesPerFeature }, (_, k) =>
      quantile(col, k / (candidatesPerFeature - 1)),
    );
  };
  const grids = Array.from({ length: d }, (_, j) =>
    lock.has(j) ? [] : quant(j).filter((v) => !ranges || (v >= ranges[j][0] && v <= ranges[j][1])),
  );
  let p = start;
  for (let step = 0; step < maxChanges; step++) {
    let best = null;
    for (let j = 0; j < d; j++) {
      if (lock.has(j) || (changed.size >= maxChanges && !changed.has(j))) continue;
      const trials = grids[j].map((v) => {
        const c = Float64Array.from(cur);
        c[j] = v;
        return c;
      });
      if (!trials.length) continue;
      const preds = f(trials);
      preds.forEach((q, k) => {
        const gain = direction === "above" ? q - p : p - q;
        const cost = Math.abs(trials[k][j] - cur[j]) / (sd[j] || 1);
        const crossed = wants(q);
        const merit = (crossed ? 1e3 : 0) + gain / (1 + 0.1 * cost);
        if (gain > 1e-9 && (!best || merit > best.merit))
          best = { j, value: trials[k][j], q, merit, crossed };
      });
    }
    if (!best) break;
    cur[best.j] = best.value;
    changed.add(best.j);
    p = best.q;
    if (best.crossed) break;
  }
  const changes = [...changed].map((j) => ({
    feature: featureNames?.[j] || `x${j}`,
    index: j,
    from: x[j],
    to: cur[j],
    change: cur[j] - x[j],
    standardised: (cur[j] - x[j]) / (sd[j] || 1),
  }));
  return {
    found: wants(p),
    changes,
    prediction: p,
    original: start,
    distance: Math.sqrt(changes.reduce((s, c) => s + c.standardised ** 2, 0)),
    counterfactual: Array.from(cur),
  };
}

// ---------------------------------------------------------------------------------------------
// Global surrogate
// ---------------------------------------------------------------------------------------------
export function surrogateTree(
  est,
  data,
  { maxDepth = 3, featureNames = null, classes = null } = {},
) {
  const X = data.X;
  if (data.task === "classification") {
    const labels = Int32Array.from(est.predictLabels(X));
    const tree = new DecisionTree({
      task: "classification",
      maxDepth,
      minSamplesLeaf: Math.max(2, Math.floor(X.length / 200)),
    }).fit(X, labels, { nClasses: data.nClasses });
    const pred = tree.predict(X);
    let ok = 0;
    labels.forEach((l, i) => {
      if (l === pred[i]) ok++;
    });
    return {
      fidelity: ok / X.length,
      text: tree.toText(featureNames, classes, maxDepth),
      leaves: tree.leaves,
      depth: tree.depth,
      importance: tree.featureImportance(),
    };
  }
  const target = Float64Array.from(est.predictValues(X));
  const tree = new DecisionTree({
    task: "regression",
    maxDepth,
    minSamplesLeaf: Math.max(2, Math.floor(X.length / 200)),
  }).fit(X, target);
  const pred = tree.predict(X);
  const m = mean(Array.from(target));
  let ssRes = 0;
  let ssTot = 0;
  target.forEach((v, i) => {
    ssRes += (v - pred[i]) ** 2;
    ssTot += (v - m) ** 2;
  });
  return {
    fidelity: ssTot ? 1 - ssRes / ssTot : 1,
    text: tree.toText(featureNames, null, maxDepth),
    leaves: tree.leaves,
    depth: tree.depth,
    importance: tree.featureImportance(),
  };
}

// ---------------------------------------------------------------------------------------------
// Probability calibration
// ---------------------------------------------------------------------------------------------
export class PlattCalibrator {
  fit(scores, y) {
    const z = Array.from(scores, (p) =>
      Math.log(Math.min(1 - 1e-6, Math.max(1e-6, p)) / (1 - Math.min(1 - 1e-6, Math.max(1e-6, p)))),
    );
    const { A, B } = fitPlatt(
      z,
      y.map((v) => (v === 1 ? 1 : -1)),
    );
    this.A = A;
    this.B = B;
    return this;
  }
  transform(scores) {
    return Array.from(scores, (p) => {
      const pc = Math.min(1 - 1e-6, Math.max(1e-6, p));
      return 1 / (1 + Math.exp(this.A * Math.log(pc / (1 - pc)) + this.B));
    });
  }
  toJSON() {
    return { kind: "platt", A: this.A, B: this.B };
  }
}

// Isotonic regression by pool-adjacent-violators; monotone step function mapping score -> probability.
export class IsotonicCalibrator {
  fit(scores, y) {
    const order = Array.from({ length: scores.length }, (_, i) => i).sort(
      (a, b) => scores[a] - scores[b],
    );
    const blocks = [];
    for (const i of order) {
      blocks.push({ sum: y[i] === 1 ? 1 : 0, n: 1, lo: scores[i], hi: scores[i] });
      while (
        blocks.length > 1 &&
        blocks.at(-2).sum / blocks.at(-2).n > blocks.at(-1).sum / blocks.at(-1).n
      ) {
        const b = blocks.pop();
        const a = blocks.pop();
        blocks.push({ sum: a.sum + b.sum, n: a.n + b.n, lo: a.lo, hi: b.hi });
      }
    }
    this.xs = blocks.map((b) => (b.lo + b.hi) / 2);
    this.ys = blocks.map((b) => b.sum / b.n);
    return this;
  }

  transform(scores) {
    return Array.from(scores, (p) => {
      if (p <= this.xs[0]) return this.ys[0];
      if (p >= this.xs.at(-1)) return this.ys.at(-1);
      let lo = 0;
      let hi = this.xs.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (this.xs[mid] <= p) lo = mid;
        else hi = mid;
      }
      const t = (p - this.xs[lo]) / (this.xs[hi] - this.xs[lo] || 1);
      return this.ys[lo] + t * (this.ys[hi] - this.ys[lo]);
    });
  }

  toJSON() {
    return { kind: "isotonic", xs: this.xs, ys: this.ys };
  }
}

export function calibratorFromJSON(j) {
  if (j.kind === "platt") {
    const c = new PlattCalibrator();
    c.A = j.A;
    c.B = j.B;
    return c;
  }
  const c = new IsotonicCalibrator();
  c.xs = j.xs;
  c.ys = j.ys;
  return c;
}

// Fit both calibrators on a calibration split and compare expected calibration error on a held-out split.
export function calibrateBinary(est, calib, test, { bins = 10 } = {}) {
  const pc = est.predictProba(calib.X).map((p) => p[1]);
  const pt = est.predictProba(test.X).map((p) => p[1]);
  const ece = (p) =>
    calibration(
      Array.from(test.y),
      p.map((v) => [1 - v, v]),
      bins,
    ).ece;
  const platt = new PlattCalibrator().fit(pc, calib.y);
  const iso = new IsotonicCalibrator().fit(pc, calib.y);
  const results = {
    none: { ece: ece(pt) },
    platt: { ece: ece(platt.transform(pt)) },
    isotonic: { ece: ece(iso.transform(pt)) },
  };
  const best = Object.entries(results).sort((a, b) => a[1].ece - b[1].ece)[0][0];
  return { results, best, calibrator: best === "platt" ? platt : best === "isotonic" ? iso : null };
}

export { argmax, round, sigmoid, colMeans };
