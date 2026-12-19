// Instance-based and probabilistic classifiers: KD-tree nearest neighbours (classification and regression),
// Gaussian / multinomial / Bernoulli naive Bayes, linear and quadratic discriminant analysis, nearest centroid.
import {
  colMeans,
  colStds,
  covariance,
  cholesky,
  choleskySolve,
  logSumExp,
  argmax,
  softmax,
  solveSPD,
  zeros,
  sqDist,
  mean,
} from "./linalg.mjs";
import { f64ToB64, b64ToF64 } from "./codec.mjs";
import { DataError } from "./dataset.mjs";

// ---------------------------------------------------------------------------------------------
// KD-tree with a bounded max-heap for k-nearest-neighbour queries
// ---------------------------------------------------------------------------------------------
export class KDTree {
  constructor(points, { leafSize = 16, metric = "euclidean" } = {}) {
    this.points = points;
    this.d = points[0].length;
    this.leafSize = leafSize;
    this.metric = metric;
    this.index = Int32Array.from({ length: points.length }, (_, i) => i);
    this.nodes = [];
    this.build(0, points.length, 0);
  }

  dist(a, b) {
    if (this.metric === "manhattan") {
      let s = 0;
      for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
      return s;
    }
    return sqDist(a, b);
  }

  build(lo, hi, depth) {
    const id = this.nodes.length;
    const node = { lo, hi, axis: -1, split: 0, left: -1, right: -1 };
    this.nodes.push(node);
    if (hi - lo <= this.leafSize) return id;
    let axis = 0;
    let spread = -1;
    for (let j = 0; j < this.d; j++) {
      let mn = Infinity;
      let mx = -Infinity;
      for (let k = lo; k < hi; k++) {
        const v = this.points[this.index[k]][j];
        if (v < mn) mn = v;
        if (v > mx) mx = v;
      }
      if (mx - mn > spread) {
        spread = mx - mn;
        axis = j;
      }
    }
    if (spread <= 0) return id;
    const slice = Array.from(this.index.subarray(lo, hi)).sort(
      (a, b) => this.points[a][axis] - this.points[b][axis],
    );
    this.index.set(slice, lo);
    const mid = (lo + hi) >> 1;
    node.axis = axis;
    node.split = this.points[this.index[mid]][axis];
    node.left = this.build(lo, mid, depth + 1);
    node.right = this.build(mid, hi, depth + 1);
    return id;
  }

  // Returns the k nearest { index, distance } pairs, nearest first. Distances are Euclidean (or L1).
  query(q, k) {
    const heap = [];
    const push = (dist, idx) => {
      heap.push([dist, idx]);
      let c = heap.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heap[p][0] >= heap[c][0]) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        c = p;
      }
    };
    const popMax = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let c = 0;
        for (;;) {
          const l = 2 * c + 1;
          const r = l + 1;
          let m = c;
          if (l < heap.length && heap[l][0] > heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] > heap[m][0]) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]];
          c = m;
        }
      }
      return top;
    };
    const search = (id) => {
      const node = this.nodes[id];
      if (node.axis === -1) {
        for (let t = node.lo; t < node.hi; t++) {
          const i = this.index[t];
          const dd = this.dist(q, this.points[i]);
          if (heap.length < k) push(dd, i);
          else if (dd < heap[0][0]) {
            popMax();
            push(dd, i);
          }
        }
        return;
      }
      const diff = q[node.axis] - node.split;
      const [near, far] = diff < 0 ? [node.left, node.right] : [node.right, node.left];
      search(near);
      const planeDist = this.metric === "manhattan" ? Math.abs(diff) : diff * diff;
      if (heap.length < k || planeDist < heap[0][0]) search(far);
    };
    search(0);
    return heap
      .sort((a, b) => a[0] - b[0])
      .map(([dd, i]) => ({ index: i, distance: this.metric === "manhattan" ? dd : Math.sqrt(dd) }));
  }

  // All points within a Euclidean radius (used by DBSCAN).
  radius(q, r) {
    const out = [];
    const r2 = this.metric === "manhattan" ? r : r * r;
    const search = (id) => {
      const node = this.nodes[id];
      if (node.axis === -1) {
        for (let t = node.lo; t < node.hi; t++) {
          const i = this.index[t];
          if (this.dist(q, this.points[i]) <= r2) out.push(i);
        }
        return;
      }
      const diff = q[node.axis] - node.split;
      const [near, far] = diff < 0 ? [node.left, node.right] : [node.right, node.left];
      search(near);
      if ((this.metric === "manhattan" ? Math.abs(diff) : diff * diff) <= r2) search(far);
    };
    search(0);
    return out;
  }
}

// ---------------------------------------------------------------------------------------------
// k-nearest neighbours
// ---------------------------------------------------------------------------------------------
export class KNN {
  constructor({ task = "classification", k = 5, weights = "uniform", metric = "euclidean" } = {}) {
    if (!["uniform", "distance"].includes(weights))
      throw new DataError("weights must be uniform or distance");
    if (!["euclidean", "manhattan", "cosine"].includes(metric))
      throw new DataError("metric must be euclidean, manhattan or cosine");
    Object.assign(this, { task, k, weights, metric });
    this.type = "knn";
  }

  fit(X, y, { nClasses = null } = {}) {
    this.nFeatures = X[0].length;
    this.nClasses = this.task === "classification" ? nClasses || Math.max(...y) + 1 : 0;
    this.k = Math.min(this.k, X.length);
    this.X = this.metric === "cosine" ? X.map(unit) : X.map((r) => Float64Array.from(r));
    this.y = Array.from(y);
    this.tree = this.metric === "cosine" ? null : new KDTree(this.X, { metric: this.metric });
    return this;
  }

  neighbours(row) {
    if (this.tree) return this.tree.query(row, this.k);
    const q = unit(row);
    const all = this.X.map((p, i) => ({ index: i, distance: 1 - dotU(q, p) }));
    return all.sort((a, b) => a.distance - b.distance).slice(0, this.k);
  }

  weightOf(dist) {
    return this.weights === "distance" ? 1 / Math.max(dist, 1e-12) : 1;
  }

  predictProba(X) {
    return X.map((r) => {
      const p = new Float64Array(this.nClasses);
      let total = 0;
      for (const { index, distance } of this.neighbours(r)) {
        const w = this.weightOf(distance);
        p[this.y[index]] += w;
        total += w;
      }
      return p.map((v) => v / total);
    });
  }

  predict(X) {
    if (this.task === "classification")
      return Int32Array.from(this.predictProba(X), (p) => argmax(p));
    return X.map((r) => {
      let s = 0;
      let t = 0;
      for (const { index, distance } of this.neighbours(r)) {
        const w = this.weightOf(distance);
        s += w * this.y[index];
        t += w;
      }
      return s / t;
    });
  }

  // The actual training rows that drove one prediction: a built-in explanation.
  explain(row) {
    return this.neighbours(row).map((n) => ({ ...n, label: this.y[n.index] }));
  }

  toJSON() {
    return {
      type: "knn",
      task: this.task,
      k: this.k,
      weights: this.weights,
      metric: this.metric,
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      X: this.X.map(f64ToB64),
      y: this.y,
    };
  }

  static fromJSON(j) {
    const m = new KNN({ task: j.task, k: j.k, weights: j.weights, metric: j.metric });
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.X = j.X.map(b64ToF64);
    m.y = j.y;
    m.tree = m.metric === "cosine" ? null : new KDTree(m.X, { metric: m.metric });
    return m;
  }
}

const unit = (r) => {
  let s = 0;
  for (const v of r) s += v * v;
  const n = Math.sqrt(s) || 1;
  return Float64Array.from(r, (v) => v / n);
};
const dotU = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

// ---------------------------------------------------------------------------------------------
// Naive Bayes
// ---------------------------------------------------------------------------------------------
export class GaussianNB {
  constructor({ varSmoothing = 1e-9, priors = null } = {}) {
    Object.assign(this, { varSmoothing, priors });
    this.type = "gnb";
    this.task = "classification";
  }

  fit(X, y, { nClasses = null, sampleWeight = null } = {}) {
    const d = X[0].length;
    const K = nClasses || Math.max(...y) + 1;
    this.nClasses = K;
    this.nFeatures = d;
    this.mean = Array.from({ length: K }, () => new Float64Array(d));
    this.var = Array.from({ length: K }, () => new Float64Array(d));
    const wsum = new Float64Array(K);
    X.forEach((r, i) => {
      const w = sampleWeight ? sampleWeight[i] : 1;
      wsum[y[i]] += w;
      for (let j = 0; j < d; j++) this.mean[y[i]][j] += w * r[j];
    });
    for (let k = 0; k < K; k++) for (let j = 0; j < d; j++) this.mean[k][j] /= wsum[k] || 1;
    X.forEach((r, i) => {
      const w = sampleWeight ? sampleWeight[i] : 1;
      for (let j = 0; j < d; j++) this.var[y[i]][j] += w * (r[j] - this.mean[y[i]][j]) ** 2;
    });
    let maxVar = 0;
    for (const col of colStds(X)) maxVar = Math.max(maxVar, col * col);
    const eps = this.varSmoothing * maxVar + 1e-12;
    for (let k = 0; k < K; k++)
      for (let j = 0; j < d; j++) this.var[k][j] = this.var[k][j] / (wsum[k] || 1) + eps;
    const total = wsum.reduce((s, v) => s + v, 0);
    this.logPrior = this.priors
      ? this.priors.map(Math.log)
      : Array.from(wsum, (v) => Math.log((v || 1e-12) / total));
    return this;
  }

  logJoint(row) {
    return Float64Array.from({ length: this.nClasses }, (_, k) => {
      let s = this.logPrior[k];
      for (let j = 0; j < this.nFeatures; j++)
        s +=
          -0.5 * Math.log(2 * Math.PI * this.var[k][j]) -
          (row[j] - this.mean[k][j]) ** 2 / (2 * this.var[k][j]);
      return s;
    });
  }

  predictProba(X) {
    return X.map((r) => softmax(this.logJoint(r)));
  }
  predict(X) {
    return Int32Array.from(X, (r) => argmax(this.logJoint(r)));
  }

  featureImportance() {
    const d = this.nFeatures;
    const sep = Array.from({ length: d }, (_, j) => {
      let s = 0;
      for (let a = 0; a < this.nClasses; a++)
        for (let b = a + 1; b < this.nClasses; b++)
          s += (this.mean[a][j] - this.mean[b][j]) ** 2 / (this.var[a][j] + this.var[b][j]);
      return s;
    });
    const t = sep.reduce((s, v) => s + v, 0) || 1;
    return sep.map((v) => v / t);
  }

  toJSON() {
    return {
      type: "gnb",
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      mean: this.mean.map(f64ToB64),
      var: this.var.map(f64ToB64),
      logPrior: this.logPrior,
      importance: this.featureImportance(),
    };
  }

  static fromJSON(j) {
    const m = new GaussianNB();
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.mean = j.mean.map(b64ToF64);
    m.var = j.var.map(b64ToF64);
    m.logPrior = j.logPrior;
    m.featureImportance = () => j.importance;
    return m;
  }
}

// Multinomial NB for non-negative count / frequency features (bag of words), with Laplace smoothing.
export class MultinomialNB {
  constructor({ alpha = 1 } = {}) {
    this.alpha = alpha;
    this.type = "mnb";
    this.task = "classification";
  }

  fit(X, y, { nClasses = null, sampleWeight = null } = {}) {
    const d = X[0].length;
    const K = nClasses || Math.max(...y) + 1;
    this.nClasses = K;
    this.nFeatures = d;
    const counts = Array.from({ length: K }, () => new Float64Array(d));
    const docs = new Float64Array(K);
    X.forEach((r, i) => {
      const w = sampleWeight ? sampleWeight[i] : 1;
      docs[y[i]] += w;
      for (let j = 0; j < d; j++) {
        if (r[j] < 0) throw new DataError("Multinomial naive Bayes needs non-negative features");
        counts[y[i]][j] += w * r[j];
      }
    });
    this.logProb = counts.map((c) => {
      const tot = c.reduce((s, v) => s + v, 0) + this.alpha * d;
      return c.map((v) => Math.log((v + this.alpha) / tot));
    });
    const total = docs.reduce((s, v) => s + v, 0);
    this.logPrior = Array.from(docs, (v) => Math.log((v || 1e-12) / total));
    return this;
  }

  logJoint(row) {
    return Float64Array.from({ length: this.nClasses }, (_, k) => {
      let s = this.logPrior[k];
      for (let j = 0; j < this.nFeatures; j++) if (row[j]) s += row[j] * this.logProb[k][j];
      return s;
    });
  }

  predictProba(X) {
    return X.map((r) => softmax(this.logJoint(r)));
  }
  predict(X) {
    return Int32Array.from(X, (r) => argmax(this.logJoint(r)));
  }

  // Features whose log-probability differs most between classes.
  topFeatures(featureNames, perClass = 8) {
    return Array.from({ length: this.nClasses }, (_, k) => ({
      class: k,
      features: Array.from({ length: this.nFeatures }, (_, j) => ({
        j,
        score: this.logProb[k][j] - mean(this.logProb.filter((_, q) => q !== k).map((lp) => lp[j])),
      }))
        .sort((a, b) => b.score - a.score)
        .slice(0, perClass)
        .map(({ j, score }) => ({ feature: featureNames?.[j] || `x${j}`, score })),
    }));
  }

  toJSON() {
    return {
      type: "mnb",
      alpha: this.alpha,
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      logProb: this.logProb.map(f64ToB64),
      logPrior: this.logPrior,
    };
  }

  static fromJSON(j) {
    const m = new MultinomialNB({ alpha: j.alpha });
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.logProb = j.logProb.map(b64ToF64);
    m.logPrior = j.logPrior;
    return m;
  }
}

export class BernoulliNB {
  constructor({ alpha = 1, binarize = 0 } = {}) {
    Object.assign(this, { alpha, binarize });
    this.type = "bnb";
    this.task = "classification";
  }

  fit(X, y, { nClasses = null } = {}) {
    const d = X[0].length;
    const K = nClasses || Math.max(...y) + 1;
    this.nClasses = K;
    this.nFeatures = d;
    const on = Array.from({ length: K }, () => new Float64Array(d));
    const n = new Float64Array(K);
    X.forEach((r, i) => {
      n[y[i]]++;
      for (let j = 0; j < d; j++) if (r[j] > this.binarize) on[y[i]][j]++;
    });
    this.p = on.map((o, k) => o.map((v) => (v + this.alpha) / (n[k] + 2 * this.alpha)));
    this.logPrior = Array.from(n, (v) => Math.log((v || 1e-12) / X.length));
    return this;
  }

  logJoint(row) {
    return Float64Array.from({ length: this.nClasses }, (_, k) => {
      let s = this.logPrior[k];
      for (let j = 0; j < this.nFeatures; j++)
        s += row[j] > this.binarize ? Math.log(this.p[k][j]) : Math.log(1 - this.p[k][j]);
      return s;
    });
  }

  predictProba(X) {
    return X.map((r) => softmax(this.logJoint(r)));
  }
  predict(X) {
    return Int32Array.from(X, (r) => argmax(this.logJoint(r)));
  }
  toJSON() {
    return {
      type: "bnb",
      alpha: this.alpha,
      binarize: this.binarize,
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      p: this.p.map(f64ToB64),
      logPrior: this.logPrior,
    };
  }

  static fromJSON(j) {
    const m = new BernoulliNB({ alpha: j.alpha, binarize: j.binarize });
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.p = j.p.map(b64ToF64);
    m.logPrior = j.logPrior;
    return m;
  }
}

// ---------------------------------------------------------------------------------------------
// Discriminant analysis
// ---------------------------------------------------------------------------------------------
export class DiscriminantAnalysis {
  // kind: 'lda' shares one covariance across classes (linear boundary); 'qda' fits one per class (quadratic).
  constructor({ kind = "lda", regularization = 1e-4 } = {}) {
    if (!["lda", "qda"].includes(kind)) throw new DataError("kind must be lda or qda");
    Object.assign(this, { kind, regularization });
    this.type = kind;
    this.task = "classification";
  }

  fit(X, y, { nClasses = null } = {}) {
    const d = X[0].length;
    const K = nClasses || Math.max(...y) + 1;
    this.nClasses = K;
    this.nFeatures = d;
    const groups = Array.from({ length: K }, () => []);
    X.forEach((r, i) => groups[y[i]].push(r));
    this.means = groups.map((g) => (g.length ? colMeans(g) : new Float64Array(d)));
    this.logPrior = groups.map((g) => Math.log((g.length || 1e-12) / X.length));
    const covOf = (rows, mu) => {
      const C = zeros(d, d);
      for (const r of rows)
        for (let i = 0; i < d; i++)
          for (let j = i; j < d; j++) C[i][j] += (r[i] - mu[i]) * (r[j] - mu[j]);
      return C;
    };
    const shrink = (C, n) => {
      for (let i = 0; i < d; i++)
        for (let j = 0; j < d; j++) {
          if (j >= i) C[i][j] /= Math.max(1, n);
          if (j < i) C[i][j] = C[j][i];
        }
      for (let i = 0; i < d; i++) C[i][i] += this.regularization * (C[i][i] || 1);
      return C;
    };
    if (this.kind === "lda") {
      const C = zeros(d, d);
      groups.forEach((g, k) => {
        const part = covOf(g, this.means[k]);
        for (let i = 0; i < d; i++) for (let j = i; j < d; j++) C[i][j] += part[i][j];
      });
      this.chol = [cholesky(shrink(C, X.length - K)) || fallbackChol(C, d)];
    } else {
      this.chol = groups.map(
        (g, k) =>
          cholesky(shrink(covOf(g, this.means[k]), g.length - 1)) ||
          fallbackChol(covOf(g, this.means[k]), d),
      );
    }
    this.logDet = this.chol.map(
      (L) => 2 * Array.from({ length: d }, (_, i) => Math.log(L[i][i])).reduce((s, v) => s + v, 0),
    );
    return this;
  }

  logJoint(row) {
    const d = this.nFeatures;
    return Float64Array.from({ length: this.nClasses }, (_, k) => {
      const L = this.chol[this.kind === "lda" ? 0 : k];
      const diff = Float64Array.from({ length: d }, (_, j) => row[j] - this.means[k][j]);
      const sol = choleskySolve(L, diff);
      let maha = 0;
      for (let j = 0; j < d; j++) maha += diff[j] * sol[j];
      return this.logPrior[k] - 0.5 * maha - (this.kind === "qda" ? 0.5 * this.logDet[k] : 0);
    });
  }

  predictProba(X) {
    return X.map((r) => softmax(this.logJoint(r)));
  }
  predict(X) {
    return Int32Array.from(X, (r) => argmax(this.logJoint(r)));
  }

  // LDA only: projection onto the most discriminating directions (Fisher's criterion).
  toJSON() {
    return {
      type: this.kind,
      kind: this.kind,
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      means: this.means.map(f64ToB64),
      logPrior: this.logPrior,
      chol: this.chol.map((L) => L.map(f64ToB64)),
      logDet: this.logDet,
    };
  }

  static fromJSON(j) {
    const m = new DiscriminantAnalysis({ kind: j.kind });
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.means = j.means.map(b64ToF64);
    m.logPrior = j.logPrior;
    m.chol = j.chol.map((L) => L.map(b64ToF64));
    m.logDet = j.logDet;
    return m;
  }
}

function fallbackChol(C, d) {
  const M = C.map((r, i) =>
    Float64Array.from(r, (v, j) => (i === j ? Math.max(v, 1e-6) : j > i ? v : C[j][i])),
  );
  for (let ridge = 1e-6; ridge < 1e6; ridge *= 10) {
    const A = M.map((r, i) => Float64Array.from(r, (v, j) => (i === j ? v + ridge : v)));
    const L = cholesky(A);
    if (L) return L;
  }
  throw new DataError("Covariance matrix could not be factorised");
}

export class NearestCentroid {
  constructor() {
    this.type = "centroid";
    this.task = "classification";
  }

  fit(X, y, { nClasses = null } = {}) {
    const K = nClasses || Math.max(...y) + 1;
    this.nClasses = K;
    this.nFeatures = X[0].length;
    const groups = Array.from({ length: K }, () => []);
    X.forEach((r, i) => groups[y[i]].push(r));
    this.centroids = groups.map((g) => (g.length ? colMeans(g) : new Float64Array(this.nFeatures)));
    return this;
  }

  predictProba(X) {
    return X.map((r) =>
      softmax(Float64Array.from(this.centroids, (c) => -Math.sqrt(sqDist(r, c)))),
    );
  }

  predict(X) {
    return Int32Array.from(X, (r) =>
      argmax(Float64Array.from(this.centroids, (c) => -sqDist(r, c))),
    );
  }
  toJSON() {
    return {
      type: "centroid",
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      centroids: this.centroids.map(f64ToB64),
    };
  }

  static fromJSON(j) {
    const m = new NearestCentroid();
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.centroids = j.centroids.map(b64ToF64);
    return m;
  }
}

export { solveSPD, covariance, logSumExp };
