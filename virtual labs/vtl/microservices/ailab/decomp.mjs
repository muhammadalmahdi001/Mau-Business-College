// Dimensionality reduction: PCA (eigen-decomposition of the covariance, with whitening and reconstruction error),
// truncated SVD (randomised, for non-centred / sparse-like data), exact t-SNE, classical MDS and RBF kernel PCA.
import { Rng } from "./rng.mjs";
import {
  colMeans,
  covariance,
  symmetricEigen,
  matmul,
  transpose,
  randomizedSvd,
  svd,
  sqDist,
  zeros,
  identity,
  mean,
  round,
} from "./linalg.mjs";
import { f64ToB64, b64ToF64 } from "./codec.mjs";
import { DataError } from "./dataset.mjs";

export class PCA {
  constructor({ nComponents = null, whiten = false, varianceTarget = null } = {}) {
    Object.assign(this, { nComponents, whiten, varianceTarget });
    this.type = "pca";
    this.task = "decomposition";
  }

  fit(X) {
    const n = X.length;
    const d = X[0].length;
    if (n < 2) throw new DataError("PCA needs at least 2 rows");
    const { mean: mu, cov } = covariance(X);
    const eig = symmetricEigen(cov);
    const values = Float64Array.from(eig.values, (v) => Math.max(0, v));
    const total = values.reduce((s, v) => s + v, 0) || 1;
    let k = this.nComponents || d;
    if (this.varianceTarget) {
      let acc = 0;
      k = 0;
      while (k < d && acc / total < this.varianceTarget) {
        acc += values[k];
        k++;
      }
    }
    k = Math.min(k, d);
    this.mean = mu;
    this.k = k;
    this.nFeatures = d;
    this.components = eig.vectors.slice(0, k);
    this.eigenvalues = values;
    this.explainedVariance = values.slice(0, k);
    this.explainedRatio = Float64Array.from(this.explainedVariance, (v) => v / total);
    this.cumulativeRatio = this.explainedRatio.reduce((a, v) => {
      a.push((a.at(-1) || 0) + v);
      return a;
    }, []);
    // Sign convention: the largest-magnitude loading of each component is positive, so results are reproducible.
    this.components = this.components.map((c) => {
      let mi = 0;
      for (let j = 1; j < c.length; j++) if (Math.abs(c[j]) > Math.abs(c[mi])) mi = j;
      return c[mi] < 0 ? c.map((v) => -v) : c;
    });
    return this;
  }

  transform(X) {
    return X.map((r) => {
      const out = new Float64Array(this.k);
      for (let c = 0; c < this.k; c++) {
        let s = 0;
        for (let j = 0; j < this.nFeatures; j++) s += (r[j] - this.mean[j]) * this.components[c][j];
        out[c] = this.whiten ? s / Math.sqrt(this.explainedVariance[c] || 1) : s;
      }
      return out;
    });
  }

  inverseTransform(Z) {
    return Z.map((z) => {
      const out = Float64Array.from(this.mean);
      for (let c = 0; c < this.k; c++) {
        const s = this.whiten ? z[c] * Math.sqrt(this.explainedVariance[c]) : z[c];
        for (let j = 0; j < this.nFeatures; j++) out[j] += s * this.components[c][j];
      }
      return out;
    });
  }

  reconstructionError(X) {
    const back = this.inverseTransform(this.transform(X));
    return X.map((r, i) => Math.sqrt(sqDist(r, back[i])));
  }

  // Loadings: how strongly each original feature contributes to each retained component.
  loadings(featureNames = null) {
    return this.components.map((c, k) => ({
      component: k + 1,
      explainedRatio: this.explainedRatio[k],
      loadings: Array.from(c, (v, j) => ({
        feature: featureNames?.[j] || `x${j + 1}`,
        loading: v * Math.sqrt(this.explainedVariance[k]),
      })).sort((a, b) => Math.abs(b.loading) - Math.abs(a.loading)),
    }));
  }

  toJSON() {
    return {
      type: "pca",
      k: this.k,
      nFeatures: this.nFeatures,
      whiten: this.whiten,
      mean: f64ToB64(this.mean),
      components: this.components.map(f64ToB64),
      explainedVariance: Array.from(this.explainedVariance),
      eigenvalues: Array.from(this.eigenvalues),
    };
  }

  static fromJSON(j) {
    const p = new PCA({ whiten: j.whiten });
    p.k = j.k;
    p.nFeatures = j.nFeatures;
    p.mean = b64ToF64(j.mean);
    p.components = j.components.map(b64ToF64);
    p.explainedVariance = Float64Array.from(j.explainedVariance);
    p.eigenvalues = Float64Array.from(j.eigenvalues);
    const total = p.eigenvalues.reduce((s, v) => s + v, 0) || 1;
    p.explainedRatio = Float64Array.from(p.explainedVariance, (v) => v / total);
    p.cumulativeRatio = Array.from(p.explainedRatio).reduce((a, v) => {
      a.push((a.at(-1) || 0) + v);
      return a;
    }, []);
    return p;
  }
}

// Truncated SVD works on the raw (uncentred) matrix, which is what text / count data call for.
export class TruncatedSVD {
  constructor({ nComponents = 2, seed = "tsvd" } = {}) {
    this.k = nComponents;
    this.rng = new Rng(seed);
    this.type = "tsvd";
    this.task = "decomposition";
  }

  fit(X) {
    const k = Math.min(this.k, X.length, X[0].length);
    const res =
      X.length * X[0].length > 400000 ? randomizedSvd(X, k, { rng: this.rng }) : svd(X, k);
    this.k = k;
    this.S = Float64Array.from(res.S);
    this.Vt = res.Vt.slice(0, k).map((v) => Float64Array.from(v));
    const total = X.reduce((s, r) => s + r.reduce((q, v) => q + v * v, 0), 0) || 1;
    this.explainedRatio = Float64Array.from(this.S, (s) => (s * s) / total);
    return this;
  }

  transform(X) {
    return X.map((r) =>
      Float64Array.from(this.Vt, (v) => {
        let s = 0;
        for (let j = 0; j < r.length; j++) s += r[j] * v[j];
        return s;
      }),
    );
  }
}

// ---------------------------------------------------------------------------------------------
// t-SNE (exact gradients, O(n^2)): suitable for up to a few thousand points
// ---------------------------------------------------------------------------------------------
export class TSNE {
  constructor({
    perplexity = 30,
    nComponents = 2,
    learningRate = 200,
    iterations = 750,
    earlyExaggeration = 12,
    seed = "tsne",
  } = {}) {
    Object.assign(this, { perplexity, nComponents, learningRate, iterations, earlyExaggeration });
    this.rng = new Rng(seed);
    this.type = "tsne";
    this.task = "decomposition";
  }

  // Binary search for the Gaussian bandwidth that gives each row the requested perplexity.
  affinities(X) {
    const n = X.length;
    const P = zeros(n, n);
    const target = Math.log(this.perplexity);
    const D = zeros(n, n);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const d2 = sqDist(X[i], X[j]);
        D[i][j] = D[j][i] = d2;
      }
    for (let i = 0; i < n; i++) {
      let lo = 1e-20;
      let hi = 1e20;
      let beta = 1;
      for (let it = 0; it < 60; it++) {
        let sum = 0;
        let h = 0;
        for (let j = 0; j < n; j++) {
          if (j === i) continue;
          const p = Math.exp(-D[i][j] * beta);
          P[i][j] = p;
          sum += p;
          h += D[i][j] * beta * p;
        }
        sum = Math.max(sum, 1e-300);
        const H = Math.log(sum) + h / sum;
        if (Math.abs(H - target) < 1e-5) break;
        if (H > target) {
          lo = beta;
          beta = hi >= 1e20 ? beta * 2 : (beta + hi) / 2;
        } else {
          hi = beta;
          beta = lo <= 1e-20 ? beta / 2 : (beta + lo) / 2;
        }
      }
      let s = 0;
      for (let j = 0; j < n; j++) s += P[i][j];
      for (let j = 0; j < n; j++) P[i][j] /= s || 1;
    }
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const v = (P[i][j] + P[j][i]) / (2 * n);
        P[i][j] = P[j][i] = Math.max(v, 1e-12);
      }
    return P;
  }

  fit(X, { onIter = null, shouldStop = null } = {}) {
    const n = X.length;
    if (n > 2500)
      throw new DataError("t-SNE is limited to 2500 rows; reduce with PCA or sample first.");
    if (n < 5) throw new DataError("t-SNE needs at least 5 rows");
    this.perplexity = Math.min(this.perplexity, Math.max(2, (n - 1) / 3));
    const dim = this.nComponents;
    const P = this.affinities(X);
    const Y = Array.from({ length: n }, () =>
      Float64Array.from({ length: dim }, () => this.rng.norm() * 1e-4),
    );
    const vel = Array.from({ length: n }, () => new Float64Array(dim));
    const gains = Array.from({ length: n }, () => new Float64Array(dim).fill(1));
    const Q = zeros(n, n);
    this.klHistory = [];
    for (let it = 0; it < this.iterations; it++) {
      if (shouldStop?.()) break;
      const exag = it < 250 ? this.earlyExaggeration : 1;
      let z = 0;
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const q = 1 / (1 + sqDist(Y[i], Y[j]));
          Q[i][j] = Q[j][i] = q;
          z += 2 * q;
        }
      const grad = Array.from({ length: n }, () => new Float64Array(dim));
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          if (i === j) continue;
          const mult = (exag * P[i][j] - Q[i][j] / z) * Q[i][j];
          for (let c = 0; c < dim; c++) grad[i][c] += 4 * mult * (Y[i][c] - Y[j][c]);
        }
      }
      const momentum = it < 250 ? 0.5 : 0.8;
      for (let i = 0; i < n; i++) {
        for (let c = 0; c < dim; c++) {
          gains[i][c] =
            Math.sign(grad[i][c]) !== Math.sign(vel[i][c]) ? gains[i][c] + 0.2 : gains[i][c] * 0.8;
          gains[i][c] = Math.max(gains[i][c], 0.01);
          vel[i][c] = momentum * vel[i][c] - this.learningRate * gains[i][c] * grad[i][c];
          Y[i][c] += vel[i][c];
        }
      }
      const cm = colMeans(Y);
      for (const y of Y) for (let c = 0; c < dim; c++) y[c] -= cm[c];
      if (it % 25 === 0 || it === this.iterations - 1) {
        let kl = 0;
        for (let i = 0; i < n; i++)
          for (let j = 0; j < n; j++)
            if (i !== j) kl += P[i][j] * Math.log(P[i][j] / Math.max(Q[i][j] / z, 1e-300));
        this.klHistory.push({ iteration: it, kl });
        onIter?.({
          iteration: it,
          kl,
          embedding: it % 100 === 0 ? Y.map((y) => Array.from(y)) : null,
        });
      }
    }
    this.embedding = Y;
    this.kl = this.klHistory.at(-1)?.kl ?? null;
    return this;
  }
}

// Trustworthiness of an embedding: do low-dimensional neighbours remain neighbours in the original space?
export function trustworthiness(X, Y, k = 5) {
  const n = X.length;
  const rankIn = (data, i) => {
    const order = Array.from({ length: n }, (_, j) => j)
      .filter((j) => j !== i)
      .sort((a, b) => sqDist(data[i], data[a]) - sqDist(data[i], data[b]));
    const rank = new Int32Array(n);
    order.forEach((j, r) => {
      rank[j] = r + 1;
    });
    return { order, rank };
  };
  let penalty = 0;
  for (let i = 0; i < n; i++) {
    const high = rankIn(X, i);
    const low = rankIn(Y, i);
    for (const j of low.order.slice(0, k)) if (high.rank[j] > k) penalty += high.rank[j] - k;
  }
  const norm = 2 / (n * k * (2 * n - 3 * k - 1)) || 0;
  return 1 - norm * penalty;
}

// Classical (Torgerson) multidimensional scaling from a distance matrix or from points.
export function mds(X, nComponents = 2) {
  const n = X.length;
  const D2 = zeros(n, n);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) D2[i][j] = D2[j][i] = sqDist(X[i], X[j]);
  const rowMean = D2.map((r) => mean(Array.from(r)));
  const grand = mean(rowMean);
  const B = zeros(n, n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) B[i][j] = -0.5 * (D2[i][j] - rowMean[i] - rowMean[j] + grand);
  const eig = symmetricEigen(B);
  const k = Math.min(nComponents, n);
  const coords = Array.from({ length: n }, () => new Float64Array(k));
  for (let c = 0; c < k; c++) {
    const s = Math.sqrt(Math.max(0, eig.values[c]));
    for (let i = 0; i < n; i++) coords[i][c] = eig.vectors[c][i] * s;
  }
  const posSum = Array.from(eig.values).reduce((s, v) => s + Math.max(0, v), 0) || 1;
  return {
    coords,
    eigenvalues: Array.from(eig.values.slice(0, k)),
    explained: Array.from(eig.values.slice(0, k), (v) => Math.max(0, v) / posSum),
  };
}

export class KernelPCA {
  constructor({ nComponents = 2, gamma = null } = {}) {
    this.k = nComponents;
    this.gamma = gamma;
    this.type = "kpca";
    this.task = "decomposition";
  }

  fit(X) {
    const n = X.length;
    if (n > 2000) throw new DataError("Kernel PCA is limited to 2000 rows");
    this.X = X.map((r) => Float64Array.from(r));
    const d = X[0].length;
    const gamma = this.gamma || 1 / d;
    this.gammaValue = gamma;
    const K = zeros(n, n);
    for (let i = 0; i < n; i++)
      for (let j = i; j < n; j++) {
        const v = Math.exp(-gamma * sqDist(X[i], X[j]));
        K[i][j] = K[j][i] = v;
      }
    this.rowMeans = K.map((r) => mean(Array.from(r)));
    this.grand = mean(this.rowMeans);
    const Kc = zeros(n, n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        Kc[i][j] = K[i][j] - this.rowMeans[i] - this.rowMeans[j] + this.grand;
    const eig = symmetricEigen(Kc);
    this.k = Math.min(this.k, n);
    this.lambdas = Array.from(eig.values.slice(0, this.k));
    this.alphas = eig.vectors
      .slice(0, this.k)
      .map((v, c) => Float64Array.from(v, (x) => x / Math.sqrt(Math.max(eig.values[c], 1e-12))));
    this.embedding = Array.from({ length: n }, (_, i) =>
      Float64Array.from({ length: this.k }, (_, c) =>
        this.alphas[c].reduce((s, a, t) => s + a * Kc[t][i], 0),
      ),
    );
    return this;
  }

  transform(Z) {
    return Z.map((r) => {
      const k = Float64Array.from(this.X, (x) => Math.exp(-this.gammaValue * sqDist(r, x)));
      const km = mean(Array.from(k));
      const kc = k.map((v, t) => v - km - this.rowMeans[t] + this.grand);
      return Float64Array.from({ length: this.k }, (_, c) =>
        this.alphas[c].reduce((s, a, t) => s + a * kc[t], 0),
      );
    });
  }
}

export { matmul, transpose, identity, round };
