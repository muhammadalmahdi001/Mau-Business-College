// Unsupervised clustering: k-means (k-means++ seeding, restarts, mini-batch), DBSCAN on a KD-tree, Gaussian mixture
// models by EM (full / diagonal / spherical covariance, BIC / AIC), agglomerative hierarchical clustering with
// Lance-Williams updates and dendrogram cuts, and model-selection helpers for the number of clusters.
import { Rng } from "./rng.mjs";
import {
  sqDist,
  colMeans,
  covariance,
  cholesky,
  choleskySolve,
  zeros,
  logSumExp,
  softmax,
  argmin,
  argmax,
  mean,
} from "./linalg.mjs";
import { KDTree } from "./instance.mjs";
import { silhouette, daviesBouldin, calinskiHarabasz } from "./metrics.mjs";
import { f64ToB64, b64ToF64 } from "./codec.mjs";
import { DataError } from "./dataset.mjs";

// ---------------------------------------------------------------------------------------------
// k-means
// ---------------------------------------------------------------------------------------------
export function kmeansPlusPlus(X, k, rng) {
  const n = X.length;
  const centers = [Float64Array.from(X[rng.int(0, n - 1)])];
  const d2 = new Float64Array(n).fill(Infinity);
  while (centers.length < k) {
    const last = centers[centers.length - 1];
    for (let i = 0; i < n; i++) d2[i] = Math.min(d2[i], sqDist(X[i], last));
    const total = d2.reduce((s, v) => s + v, 0);
    if (total === 0) {
      centers.push(Float64Array.from(X[rng.int(0, n - 1)]));
      continue;
    }
    centers.push(Float64Array.from(X[rng.weighted(d2)]));
  }
  return centers;
}

export class KMeans {
  constructor({
    k = 3,
    nInit = 5,
    maxIter = 300,
    tol = 1e-6,
    miniBatch = 0,
    seed = "kmeans",
  } = {}) {
    Object.assign(this, { k, nInit, maxIter, tol, miniBatch });
    this.rng = new Rng(seed);
    this.type = "kmeans";
    this.task = "clustering";
  }

  fit(X, { onIter = null } = {}) {
    const n = X.length;
    if (this.k > n) throw new DataError(`k = ${this.k} is larger than the number of rows (${n})`);
    this.nFeatures = X[0].length;
    let best = null;
    for (let run = 0; run < this.nInit; run++) {
      const res = this.miniBatch ? this.runMiniBatch(X, run) : this.runLloyd(X, run, onIter);
      if (!best || res.inertia < best.inertia) best = res;
    }
    Object.assign(this, {
      centers: best.centers,
      labels: best.labels,
      inertia: best.inertia,
      nIter: best.iterations,
    });
    this.sizes = Array.from({ length: this.k }, (_, c) =>
      best.labels.reduce((s, l) => s + (l === c ? 1 : 0), 0),
    );
    return this;
  }

  runLloyd(X, run, onIter) {
    const n = X.length;
    const d = X[0].length;
    let centers = kmeansPlusPlus(X, this.k, this.rng.fork(`init${run}`));
    const labels = new Int32Array(n);
    let inertia = Infinity;
    let iterations = 0;
    for (; iterations < this.maxIter; iterations++) {
      let total = 0;
      const sums = Array.from({ length: this.k }, () => new Float64Array(d));
      const counts = new Int32Array(this.k);
      const worst = { i: 0, dist: -1 };
      for (let i = 0; i < n; i++) {
        let bc = 0;
        let bd = Infinity;
        for (let c = 0; c < this.k; c++) {
          const dd = sqDist(X[i], centers[c]);
          if (dd < bd) {
            bd = dd;
            bc = c;
          }
        }
        labels[i] = bc;
        total += bd;
        counts[bc]++;
        for (let j = 0; j < d; j++) sums[bc][j] += X[i][j];
        if (bd > worst.dist) {
          worst.dist = bd;
          worst.i = i;
        }
      }
      let shift = 0;
      const next = centers.map((c, ci) => {
        if (!counts[ci]) return Float64Array.from(X[worst.i]);
        const m = sums[ci].map((v) => v / counts[ci]);
        shift = Math.max(shift, sqDist(m, c));
        return m;
      });
      centers = next;
      onIter?.({ run, iteration: iterations + 1, inertia: total });
      const converged =
        Math.abs(inertia - total) <= this.tol * Math.max(1, total) || shift < this.tol * this.tol;
      inertia = total;
      if (converged) {
        iterations++;
        break;
      }
    }
    return { centers, labels, inertia, iterations };
  }

  runMiniBatch(X, run) {
    const n = X.length;
    const d = X[0].length;
    const rng = this.rng.fork(`mb${run}`);
    const centers = kmeansPlusPlus(X, this.k, rng);
    const counts = new Float64Array(this.k);
    const batch = Math.min(this.miniBatch, n);
    const iterations = Math.min(this.maxIter, Math.max(50, Math.ceil((n / batch) * 10)));
    for (let it = 0; it < iterations; it++) {
      for (const i of rng.sample(n, batch)) {
        let bc = 0;
        let bd = Infinity;
        for (let c = 0; c < this.k; c++) {
          const dd = sqDist(X[i], centers[c]);
          if (dd < bd) {
            bd = dd;
            bc = c;
          }
        }
        counts[bc]++;
        const eta = 1 / counts[bc];
        for (let j = 0; j < d; j++) centers[bc][j] += eta * (X[i][j] - centers[bc][j]);
      }
    }
    const labels = new Int32Array(n);
    let inertia = 0;
    for (let i = 0; i < n; i++) {
      const c = this.assign(X[i], centers);
      labels[i] = c.index;
      inertia += c.dist;
    }
    return { centers, labels, inertia, iterations };
  }

  assign(row, centers = this.centers) {
    let bc = 0;
    let bd = Infinity;
    for (let c = 0; c < centers.length; c++) {
      const dd = sqDist(row, centers[c]);
      if (dd < bd) {
        bd = dd;
        bc = c;
      }
    }
    return { index: bc, dist: bd };
  }

  predict(X) {
    return Int32Array.from(X, (r) => this.assign(r).index);
  }
  transform(X) {
    return X.map((r) => Float64Array.from(this.centers, (c) => Math.sqrt(sqDist(r, c))));
  }

  toJSON() {
    return {
      type: "kmeans",
      k: this.k,
      nFeatures: this.nFeatures,
      centers: this.centers.map(f64ToB64),
      inertia: this.inertia,
      sizes: this.sizes,
    };
  }

  static fromJSON(j) {
    const m = new KMeans({ k: j.k });
    m.nFeatures = j.nFeatures;
    m.centers = j.centers.map(b64ToF64);
    m.inertia = j.inertia;
    m.sizes = j.sizes;
    return m;
  }
}

// ---------------------------------------------------------------------------------------------
// DBSCAN
// ---------------------------------------------------------------------------------------------
export class DBSCAN {
  constructor({ eps = 0.5, minSamples = 5, metric = "euclidean" } = {}) {
    Object.assign(this, { eps, minSamples, metric });
    this.type = "dbscan";
    this.task = "clustering";
  }

  fit(X) {
    const n = X.length;
    const tree = new KDTree(X, { metric: this.metric });
    const labels = new Int32Array(n).fill(-2);
    const neighbours = new Array(n);
    const nb = (i) => neighbours[i] || (neighbours[i] = tree.radius(X[i], this.eps));
    let cluster = 0;
    const core = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      if (labels[i] !== -2) continue;
      const nbrs = nb(i);
      if (nbrs.length < this.minSamples) {
        labels[i] = -1;
        continue;
      }
      core[i] = 1;
      labels[i] = cluster;
      const queue = nbrs.filter((j) => j !== i);
      for (let q = 0; q < queue.length; q++) {
        const j = queue[q];
        if (labels[j] === -1) labels[j] = cluster;
        if (labels[j] !== -2) continue;
        labels[j] = cluster;
        const nj = nb(j);
        if (nj.length >= this.minSamples) {
          core[j] = 1;
          for (const t of nj)
            if ((labels[t] < 0 && labels[t] !== -1) || labels[t] === -2) queue.push(t);
        }
      }
      cluster++;
    }
    this.labels = labels;
    this.nClusters = cluster;
    this.noise = labels.reduce((s, l) => s + (l === -1 ? 1 : 0), 0);
    this.coreIdx = Array.from({ length: n }, (_, i) => i).filter((i) => core[i]);
    this.coreX = this.coreIdx.map((i) => X[i]);
    this.coreLabels = this.coreIdx.map((i) => labels[i]);
    return this;
  }

  // Assign new points to the cluster of the nearest core sample within eps, else noise (-1).
  predict(X) {
    return Int32Array.from(X, (r) => {
      let bd = Infinity;
      let bl = -1;
      this.coreX.forEach((c, k) => {
        const dd = Math.sqrt(sqDist(r, c));
        if (dd < bd) {
          bd = dd;
          bl = this.coreLabels[k];
        }
      });
      return bd <= this.eps ? bl : -1;
    });
  }
}

// Suggest eps from the sorted k-distance curve: the point of maximum curvature (knee).
export function suggestEps(X, k = 5) {
  const tree = new KDTree(X);
  const kd = X.map((r) => tree.query(r, Math.min(k + 1, X.length)).at(-1).distance).sort(
    (a, b) => a - b,
  );
  const n = kd.length;
  let bestIdx = 0;
  let bestDist = -1;
  const x0 = 0;
  const y0 = kd[0];
  const x1 = n - 1;
  const y1 = kd[n - 1];
  for (let i = 0; i < n; i++) {
    const dist =
      Math.abs((y1 - y0) * i - (x1 - x0) * (kd[i] - y0) + x1 * y0 - y1 * x0) /
      Math.sqrt((y1 - y0) ** 2 + (x1 - x0) ** 2 || 1);
    if (dist > bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }
  return {
    eps: kd[bestIdx],
    kDistances: kd.filter((_, i) => i % Math.max(1, Math.floor(n / 100)) === 0),
  };
}

// ---------------------------------------------------------------------------------------------
// Gaussian mixture model (EM)
// ---------------------------------------------------------------------------------------------
export class GaussianMixture {
  constructor({
    k = 3,
    covariance: cov = "full",
    maxIter = 200,
    tol = 1e-5,
    regularization = 1e-6,
    nInit = 3,
    seed = "gmm",
  } = {}) {
    if (!["full", "diag", "spherical"].includes(cov))
      throw new DataError("covariance must be full, diag or spherical");
    Object.assign(this, { k, covType: cov, maxIter, tol, regularization, nInit });
    this.rng = new Rng(seed);
    this.type = "gmm";
    this.task = "clustering";
  }

  fit(X, { onIter = null } = {}) {
    const n = X.length;
    const d = X[0].length;
    if (n < this.k * 2) throw new DataError("Need at least two rows per component");
    this.nFeatures = d;
    let best = null;
    for (let run = 0; run < this.nInit; run++) {
      const res = this.runEm(X, run, onIter);
      if (!best || res.logLik > best.logLik) best = res;
    }
    Object.assign(this, best);
    const params =
      this.k -
      1 +
      this.k * d +
      (this.covType === "full"
        ? (this.k * d * (d + 1)) / 2
        : this.covType === "diag"
          ? this.k * d
          : this.k);
    this.bic = -2 * this.logLik + params * Math.log(n);
    this.aic = -2 * this.logLik + 2 * params;
    return this;
  }

  runEm(X, run, onIter) {
    const n = X.length;
    const d = X[0].length;
    const k = this.k;
    const km = new KMeans({ k, nInit: 1, seed: `${this.rng.seed}/init${run}` }).fit(X);
    const total = colMeans(X);
    const globalVar = Float64Array.from(
      { length: d },
      (_, j) => X.reduce((s, r) => s + (r[j] - total[j]) ** 2, 0) / n + this.regularization,
    );
    let means = km.centers.map((c) => Float64Array.from(c));
    let weights = Array.from({ length: k }, (_, c) => Math.max(1, km.sizes[c]) / n);
    let covs = means.map(() => this.initCov(globalVar, d));
    let prevLL = -Infinity;
    let resp = X.map(() => new Float64Array(k));
    let logLik = -Infinity;
    let iterations = 0;
    for (; iterations < this.maxIter; iterations++) {
      const chols = covs.map((c) => this.factor(c, d));
      logLik = 0;
      for (let i = 0; i < n; i++) {
        const lp = Float64Array.from(
          { length: k },
          (_, c) => Math.log(weights[c]) + this.logPdf(X[i], means[c], chols[c], d),
        );
        const lse = logSumExp(lp);
        logLik += lse;
        for (let c = 0; c < k; c++) resp[i][c] = Math.exp(lp[c] - lse);
      }
      onIter?.({ run, iteration: iterations + 1, logLik });
      if (Math.abs(logLik - prevLL) < this.tol * Math.abs(logLik || 1)) {
        iterations++;
        break;
      }
      prevLL = logLik;
      for (let c = 0; c < k; c++) {
        let nk = 0;
        for (let i = 0; i < n; i++) nk += resp[i][c];
        nk = Math.max(nk, 1e-10);
        weights[c] = nk / n;
        const mu = new Float64Array(d);
        for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) mu[j] += resp[i][c] * X[i][j];
        for (let j = 0; j < d; j++) mu[j] /= nk;
        means[c] = mu;
        covs[c] = this.mStepCov(X, resp, c, mu, nk, d);
      }
    }
    return {
      means,
      weights,
      covs,
      logLik,
      nIter: iterations,
      converged: iterations < this.maxIter,
    };
  }

  initCov(globalVar, d) {
    if (this.covType === "full") {
      const C = zeros(d, d);
      for (let j = 0; j < d; j++) C[j][j] = globalVar[j];
      return C;
    }
    if (this.covType === "diag") return Float64Array.from(globalVar);
    return globalVar.reduce((s, v) => s + v, 0) / d;
  }

  mStepCov(X, resp, c, mu, nk, d) {
    const n = X.length;
    if (this.covType === "full") {
      const C = zeros(d, d);
      for (let i = 0; i < n; i++)
        for (let a = 0; a < d; a++) {
          const da = (X[i][a] - mu[a]) * resp[i][c];
          for (let b = a; b < d; b++) C[a][b] += da * (X[i][b] - mu[b]);
        }
      for (let a = 0; a < d; a++)
        for (let b = a; b < d; b++) {
          C[a][b] /= nk;
          C[b][a] = C[a][b];
        }
      for (let a = 0; a < d; a++) C[a][a] += this.regularization;
      return C;
    }
    const v = new Float64Array(d);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < d; j++) v[j] += resp[i][c] * (X[i][j] - mu[j]) ** 2;
    for (let j = 0; j < d; j++) v[j] = v[j] / nk + this.regularization;
    return this.covType === "diag" ? v : v.reduce((s, x) => s + x, 0) / d;
  }

  factor(C, d) {
    if (this.covType === "full") {
      let M = C;
      let ridge = 0;
      for (let t = 0; t < 12; t++) {
        const L = cholesky(M);
        if (L)
          return {
            L,
            logDet:
              2 * Array.from({ length: d }, (_, i) => Math.log(L[i][i])).reduce((s, v) => s + v, 0),
          };
        ridge = ridge ? ridge * 10 : 1e-8;
        M = C.map((r, i) => Float64Array.from(r, (v, j) => (i === j ? v + ridge : v)));
      }
      throw new DataError("Mixture covariance became singular");
    }
    if (this.covType === "diag") return { v: C, logDet: C.reduce((s, x) => s + Math.log(x), 0) };
    return { s: C, logDet: d * Math.log(C) };
  }

  logPdf(x, mu, f, d) {
    let maha = 0;
    if (f.L) {
      const diff = Float64Array.from(x, (v, j) => v - mu[j]);
      const sol = choleskySolve(f.L, diff);
      for (let j = 0; j < d; j++) maha += diff[j] * sol[j];
    } else if (f.v) for (let j = 0; j < d; j++) maha += (x[j] - mu[j]) ** 2 / f.v[j];
    else for (let j = 0; j < d; j++) maha += (x[j] - mu[j]) ** 2 / f.s;
    return -0.5 * (d * Math.log(2 * Math.PI) + f.logDet + maha);
  }

  predictProba(X) {
    const d = this.nFeatures;
    const chols = this.covs.map((c) => this.factor(c, d));
    return X.map((r) =>
      softmax(
        Float64Array.from(
          { length: this.k },
          (_, c) => Math.log(this.weights[c]) + this.logPdf(r, this.means[c], chols[c], d),
        ),
      ),
    );
  }

  predict(X) {
    return Int32Array.from(this.predictProba(X), (p) => argmax(p));
  }

  // Log-likelihood of each row under the mixture (low values flag outliers).
  scoreSamples(X) {
    const d = this.nFeatures;
    const chols = this.covs.map((c) => this.factor(c, d));
    return X.map((r) =>
      logSumExp(
        Float64Array.from(
          { length: this.k },
          (_, c) => Math.log(this.weights[c]) + this.logPdf(r, this.means[c], chols[c], d),
        ),
      ),
    );
  }

  toJSON() {
    const covs = this.covs.map((c) =>
      this.covType === "full" ? c.map(f64ToB64) : this.covType === "diag" ? f64ToB64(c) : c,
    );
    return {
      type: "gmm",
      k: this.k,
      covType: this.covType,
      nFeatures: this.nFeatures,
      means: this.means.map(f64ToB64),
      weights: this.weights,
      covs,
      logLik: this.logLik,
      bic: this.bic,
      aic: this.aic,
    };
  }

  static fromJSON(j) {
    const m = new GaussianMixture({ k: j.k, covariance: j.covType });
    m.nFeatures = j.nFeatures;
    m.means = j.means.map(b64ToF64);
    m.weights = j.weights;
    m.logLik = j.logLik;
    m.bic = j.bic;
    m.aic = j.aic;
    m.covs = j.covs.map((c) =>
      j.covType === "full" ? c.map(b64ToF64) : j.covType === "diag" ? b64ToF64(c) : c,
    );
    return m;
  }
}

// ---------------------------------------------------------------------------------------------
// Agglomerative clustering
// ---------------------------------------------------------------------------------------------
export class Agglomerative {
  // linkage: ward | single | complete | average
  constructor({ k = 3, linkage = "ward" } = {}) {
    if (!["ward", "single", "complete", "average"].includes(linkage))
      throw new DataError("linkage must be ward, single, complete or average");
    Object.assign(this, { k, linkage });
    this.type = "agglomerative";
    this.task = "clustering";
  }

  fit(X) {
    const n = X.length;
    if (n > 3000)
      throw new DataError(
        "Hierarchical clustering is limited to 3000 rows (O(n^2) memory); sample the data first.",
      );
    const ward = this.linkage === "ward";
    const D = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const d2 = sqDist(X[i], X[j]);
        D[i][j] = D[j][i] = ward ? d2 : Math.sqrt(d2);
      }
    const size = new Float64Array(n).fill(1);
    const alive = new Uint8Array(n).fill(1);
    const id = Array.from({ length: n }, (_, i) => i);
    const merges = [];
    let next = n;
    for (let step = 0; step < n - 1; step++) {
      let bi = -1;
      let bj = -1;
      let bd = Infinity;
      for (let i = 0; i < n; i++) {
        if (!alive[i]) continue;
        for (let j = i + 1; j < n; j++)
          if (alive[j] && D[i][j] < bd) {
            bd = D[i][j];
            bi = i;
            bj = j;
          }
      }
      merges.push({
        a: id[bi],
        b: id[bj],
        height: ward ? Math.sqrt(2 * bd) : bd,
        size: size[bi] + size[bj],
        id: next,
      });
      for (let t = 0; t < n; t++) {
        if (!alive[t] || t === bi || t === bj) continue;
        let nd;
        if (this.linkage === "single") nd = Math.min(D[bi][t], D[bj][t]);
        else if (this.linkage === "complete") nd = Math.max(D[bi][t], D[bj][t]);
        else if (this.linkage === "average")
          nd = (size[bi] * D[bi][t] + size[bj] * D[bj][t]) / (size[bi] + size[bj]);
        else
          nd =
            ((size[bi] + size[t]) * D[bi][t] +
              (size[bj] + size[t]) * D[bj][t] -
              size[t] * D[bi][bj]) /
            (size[bi] + size[bj] + size[t]);
        D[bi][t] = D[t][bi] = nd;
      }
      size[bi] += size[bj];
      alive[bj] = 0;
      id[bi] = next++;
    }
    this.merges = merges;
    this.n = n;
    this.labels = this.cut(this.k);
    return this;
  }

  // Cut the dendrogram into k clusters by undoing the last k-1 merges.
  cut(k) {
    const n = this.n;
    const parent = Int32Array.from({ length: 2 * n }, (_, i) => i);
    const find = (x) => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    const use = this.merges.slice(0, n - k);
    for (const m of use) {
      parent[find(m.a)] = m.id;
      parent[find(m.b)] = m.id;
    }
    const roots = new Map();
    const labels = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const r = find(i);
      if (!roots.has(r)) roots.set(r, roots.size);
      labels[i] = roots.get(r);
    }
    return labels;
  }

  // Height at which the dendrogram jumps the most: a data-driven suggestion for k.
  suggestK(maxK = 10) {
    const h = this.merges.map((m) => m.height);
    let best = 2;
    let gap = -1;
    for (let k = 2; k <= Math.min(maxK, this.n - 1); k++) {
      const g = h[this.n - k] - h[this.n - k - 1];
      if (g > gap) {
        gap = g;
        best = k;
      }
    }
    return { k: best, gap };
  }

  // Cophenetic correlation: how faithfully the dendrogram preserves the original distances.
  copheneticCorrelation(X) {
    const n = this.n;
    const members = new Map(Array.from({ length: n }, (_, i) => [i, [i]]));
    const coph = [];
    const dist = [];
    for (const m of this.merges) {
      const A = members.get(m.a);
      const B = members.get(m.b);
      for (const a of A)
        for (const b of B) {
          coph.push(m.height);
          dist.push(Math.sqrt(sqDist(X[a], X[b])));
        }
      members.set(m.id, [...A, ...B]);
      members.delete(m.a);
      members.delete(m.b);
    }
    const mc = mean(coph);
    const md = mean(dist);
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (let i = 0; i < coph.length; i++) {
      sxy += (coph[i] - mc) * (dist[i] - md);
      sxx += (coph[i] - mc) ** 2;
      syy += (dist[i] - md) ** 2;
    }
    return sxy / Math.sqrt(sxx * syy || 1);
  }
}

// ---------------------------------------------------------------------------------------------
// Choosing the number of clusters
// ---------------------------------------------------------------------------------------------
export function chooseK(X, { kMin = 2, kMax = 10, seed = "choosek", onProgress = null } = {}) {
  const rows = [];
  for (let k = kMin; k <= Math.min(kMax, X.length - 1); k++) {
    const km = new KMeans({ k, nInit: 3, seed: `${seed}/${k}` }).fit(X);
    const sil = silhouette(X, km.labels, { rng: new Rng(`${seed}/sil${k}`) }).mean;
    const row = {
      k,
      inertia: km.inertia,
      silhouette: sil,
      daviesBouldin: daviesBouldin(X, km.labels),
      calinskiHarabasz: calinskiHarabasz(X, km.labels),
    };
    rows.push(row);
    onProgress?.(row);
  }
  // Elbow: largest second difference of inertia.
  let elbow = rows[0]?.k;
  let sharp = -Infinity;
  for (let i = 1; i < rows.length - 1; i++) {
    const dd = rows[i - 1].inertia - 2 * rows[i].inertia + rows[i + 1].inertia;
    if (dd > sharp) {
      sharp = dd;
      elbow = rows[i].k;
    }
  }
  const bySil = rows.reduce((b, r) => (r.silhouette > (b?.silhouette ?? -Infinity) ? r : b), null);
  const byDb = rows.reduce(
    (b, r) => (r.daviesBouldin < (b?.daviesBouldin ?? Infinity) ? r : b),
    null,
  );
  return { rows, suggestions: { elbow, silhouette: bySil?.k, daviesBouldin: byDb?.k } };
}

export { argmin };
