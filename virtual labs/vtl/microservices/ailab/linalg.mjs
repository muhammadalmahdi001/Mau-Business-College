// Dense linear algebra on matrices stored as arrays of Float64Array rows, plus the descriptive
// statistics every estimator needs. Nothing here depends on anything outside this file's folder.
import { Rng } from "./rng.mjs";

// ---------------------------------------------------------------------------------------------
// Construction and shape helpers
// ---------------------------------------------------------------------------------------------
export const zeros = (n, m) => Array.from({ length: n }, () => new Float64Array(m));

export function identity(n) {
  const I = zeros(n, n);
  for (let i = 0; i < n; i++) I[i][i] = 1;
  return I;
}

export const clone = (A) => A.map((r) => Float64Array.from(r));
export const rowsOf = (X) => (X.length ? X[0].length : 0);

// Coerce an array of arrays (or typed arrays) into an array of Float64Array rows.
export function toMatrix(X) {
  const out = new Array(X.length);
  for (let i = 0; i < X.length; i++)
    out[i] = X[i] instanceof Float64Array ? X[i] : Float64Array.from(X[i]);
  return out;
}

export function transpose(A) {
  const n = A.length;
  const m = n ? A[0].length : 0;
  const T = zeros(m, n);
  for (let i = 0; i < n; i++) {
    const Ai = A[i];
    for (let j = 0; j < m; j++) T[j][i] = Ai[j];
  }
  return T;
}

export function column(A, j) {
  const c = new Float64Array(A.length);
  for (let i = 0; i < A.length; i++) c[i] = A[i][j];
  return c;
}

export const selectRows = (A, idx) => Array.from(idx, (i) => A[i]);
export function selectCols(A, cols) {
  return A.map((r) => {
    const o = new Float64Array(cols.length);
    for (let j = 0; j < cols.length; j++) o[j] = r[cols[j]];
    return o;
  });
}

export const hstack = (A, B) =>
  A.map((r, i) => {
    const o = new Float64Array(r.length + B[i].length);
    o.set(r, 0);
    o.set(B[i], r.length);
    return o;
  });

export function isFiniteMatrix(A) {
  for (const r of A) for (let j = 0; j < r.length; j++) if (!Number.isFinite(r[j])) return false;
  return true;
}

// ---------------------------------------------------------------------------------------------
// Vector and matrix arithmetic
// ---------------------------------------------------------------------------------------------
export function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export const norm2 = (a) => Math.sqrt(dot(a, a));

export function matmul(A, B) {
  const n = A.length;
  const k = B.length;
  const m = k ? B[0].length : 0;
  const C = zeros(n, m);
  for (let i = 0; i < n; i++) {
    const Ai = A[i];
    const Ci = C[i];
    for (let p = 0; p < k; p++) {
      const a = Ai[p];
      if (a === 0) continue;
      const Bp = B[p];
      for (let j = 0; j < m; j++) Ci[j] += a * Bp[j];
    }
  }
  return C;
}

export const matvec = (A, v) => {
  const out = new Float64Array(A.length);
  for (let i = 0; i < A.length; i++) out[i] = dot(A[i], v);
  return out;
};

export function vecmat(v, A) {
  const m = A[0].length;
  const out = new Float64Array(m);
  for (let i = 0; i < A.length; i++) {
    const vi = v[i];
    if (vi === 0) continue;
    const Ai = A[i];
    for (let j = 0; j < m; j++) out[j] += vi * Ai[j];
  }
  return out;
}

export const vadd = (a, b) => Float64Array.from(a, (x, i) => x + b[i]);
export const vsub = (a, b) => Float64Array.from(a, (x, i) => x - b[i]);
export const vscale = (a, s) => Float64Array.from(a, (x) => x * s);
export function axpy(alpha, x, y) {
  for (let i = 0; i < x.length; i++) y[i] += alpha * x[i];
  return y;
}

// X^T X without materialising the transpose (symmetric result).
export function gram(X, weights) {
  const d = X[0].length;
  const G = zeros(d, d);
  for (let r = 0; r < X.length; r++) {
    const row = X[r];
    const w = weights ? weights[r] : 1;
    for (let i = 0; i < d; i++) {
      const xi = row[i] * w;
      if (xi === 0) continue;
      const Gi = G[i];
      for (let j = i; j < d; j++) Gi[j] += xi * row[j];
    }
  }
  for (let i = 0; i < d; i++) for (let j = 0; j < i; j++) G[i][j] = G[j][i];
  return G;
}

// X^T y.
export function xty(X, y, weights) {
  const d = X[0].length;
  const out = new Float64Array(d);
  for (let r = 0; r < X.length; r++) {
    const w = (weights ? weights[r] : 1) * y[r];
    const row = X[r];
    for (let j = 0; j < d; j++) out[j] += row[j] * w;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Factorisations and solvers
// ---------------------------------------------------------------------------------------------
// Cholesky factor L (lower) with A = L L^T, or null when A is not positive definite.
export function cholesky(A) {
  const n = A.length;
  const L = zeros(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (s <= 1e-14) return null;
        L[i][j] = Math.sqrt(s);
      } else {
        L[i][j] = s / L[j][j];
      }
    }
  }
  return L;
}

export function choleskySolve(L, b) {
  const n = L.length;
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

// Solve a symmetric positive (semi-)definite system, adding the smallest ridge that makes it factorisable.
export function solveSPD(A, b, jitter = 0) {
  let ridge = jitter;
  const n = A.length;
  let scale = 0;
  for (let i = 0; i < n; i++) scale = Math.max(scale, Math.abs(A[i][i]));
  scale = scale || 1;
  for (let attempt = 0; attempt < 14; attempt++) {
    const M = clone(A);
    for (let i = 0; i < n; i++) M[i][i] += ridge;
    const L = cholesky(M);
    if (L) return { x: choleskySolve(L, b), ridge };
    ridge = ridge === 0 ? scale * 1e-12 : ridge * 10;
  }
  throw new Error("Matrix is singular even after regularisation");
}

// LU decomposition with partial pivoting. Returns { LU, piv, sign } or throws when singular.
export function luDecompose(A) {
  const n = A.length;
  const LU = clone(A);
  const piv = Int32Array.from({ length: n }, (_, i) => i);
  let sign = 1;
  for (let k = 0; k < n; k++) {
    let p = k;
    let best = Math.abs(LU[k][k]);
    for (let i = k + 1; i < n; i++) {
      const v = Math.abs(LU[i][k]);
      if (v > best) {
        best = v;
        p = i;
      }
    }
    if (best < 1e-300) throw new Error("Matrix is singular");
    if (p !== k) {
      [LU[p], LU[k]] = [LU[k], LU[p]];
      [piv[p], piv[k]] = [piv[k], piv[p]];
      sign = -sign;
    }
    for (let i = k + 1; i < n; i++) {
      LU[i][k] /= LU[k][k];
      const f = LU[i][k];
      if (f === 0) continue;
      for (let j = k + 1; j < n; j++) LU[i][j] -= f * LU[k][j];
    }
  }
  return { LU, piv, sign };
}

export function luSolve({ LU, piv }, b) {
  const n = LU.length;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[piv[i]];
    for (let k = 0; k < i; k++) s -= LU[i][k] * x[k];
    x[i] = s;
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = x[i];
    for (let k = i + 1; k < n; k++) s -= LU[i][k] * x[k];
    x[i] = s / LU[i][i];
  }
  return x;
}

export const solve = (A, b) => luSolve(luDecompose(A), b);

export function inverse(A) {
  const n = A.length;
  const dec = luDecompose(A);
  const cols = [];
  for (let j = 0; j < n; j++) {
    const e = new Float64Array(n);
    e[j] = 1;
    cols.push(luSolve(dec, e));
  }
  return transpose(cols);
}

export function logDet(A) {
  const { LU } = luDecompose(A);
  let s = 0;
  for (let i = 0; i < LU.length; i++) s += Math.log(Math.abs(LU[i][i]));
  return s;
}

export function determinant(A) {
  const { LU, sign } = luDecompose(A);
  let d = sign;
  for (let i = 0; i < LU.length; i++) d *= LU[i][i];
  return d;
}

// Thin QR by modified Gram-Schmidt with one re-orthogonalisation pass. Returns { Q (n x k), R (k x k) }.
export function qr(A) {
  const n = A.length;
  const k = A[0].length;
  const cols = transpose(A);
  const Q = [];
  const R = zeros(k, k);
  for (let j = 0; j < k; j++) {
    const v = Float64Array.from(cols[j]);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < Q.length; i++) {
        const r = dot(Q[i], v);
        R[i][j] += r;
        axpy(-r, Q[i], v);
      }
    }
    const nr = norm2(v);
    R[j][j] = nr;
    if (nr > 1e-12) {
      for (let i = 0; i < n; i++) v[i] /= nr;
    } else {
      v.fill(0);
    }
    Q.push(v);
  }
  return { Q: transpose(Q), R };
}

// Cyclic Jacobi eigen-decomposition of a symmetric matrix. Eigenvalues descend; vectors[i] pairs with values[i].
export function symmetricEigen(A, { maxSweeps = 80, tol = 1e-13 } = {}) {
  const n = A.length;
  const M = clone(A);
  const V = identity(n);
  for (let sweep = 0; sweep < maxSweeps; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += M[i][j] * M[i][j];
    if (Math.sqrt(off) < tol) break;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = M[p][q];
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (M[q][q] - M[p][p]) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const mkp = M[k][p];
          const mkq = M[k][q];
          M[k][p] = c * mkp - s * mkq;
          M[k][q] = s * mkp + c * mkq;
        }
        for (let k = 0; k < n; k++) {
          const mpk = M[p][k];
          const mqk = M[q][k];
          M[p][k] = c * mpk - s * mqk;
          M[q][k] = s * mpk + c * mqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p];
          const vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => M[b][b] - M[a][a]);
  return {
    values: Float64Array.from(order, (i) => M[i][i]),
    vectors: order.map((i) => column(V, i)),
  };
}

// Thin SVD of an n x m matrix via the eigen-decomposition of the smaller Gram matrix.
// Returns { U (n x r), S (r), Vt (r x m) } with r = min(n, m, k).
export function svd(A, k = Infinity) {
  const n = A.length;
  const m = A[0].length;
  const r = Math.min(n, m, k);
  if (m <= n) {
    const eig = symmetricEigen(gram(A));
    const S = new Float64Array(r);
    const Vt = [];
    const Ucols = [];
    for (let i = 0; i < r; i++) {
      S[i] = Math.sqrt(Math.max(0, eig.values[i]));
      Vt.push(eig.vectors[i]);
      const u = matvec(A, eig.vectors[i]);
      if (S[i] > 1e-12) for (let t = 0; t < n; t++) u[t] /= S[i];
      Ucols.push(u);
    }
    return { U: transpose(Ucols), S, Vt };
  }
  const t = svd(transpose(A), k);
  return { U: transpose(t.Vt), S: t.S, Vt: transpose(t.U) };
}

// Randomised truncated SVD (Halko et al.) for large matrices: range finder with power iterations.
export function randomizedSvd(
  A,
  k,
  { oversample = 8, powerIters = 3, rng = new Rng("rsvd") } = {},
) {
  const n = A.length;
  const m = A[0].length;
  const l = Math.min(m, k + oversample);
  const omega = Array.from({ length: m }, () => Float64Array.from({ length: l }, () => rng.norm()));
  let Y = matmul(A, omega);
  const At = transpose(A);
  for (let it = 0; it < powerIters; it++) {
    Y = qr(Y).Q;
    const Z = qr(matmul(At, Y)).Q;
    Y = matmul(A, Z);
  }
  const Q = qr(Y).Q;
  const B = matmul(transpose(Q), A);
  const small = svd(B, k);
  return { U: matmul(Q, small.U), S: small.S.slice(0, k), Vt: small.Vt.slice(0, k) };
}

// Ordinary least squares with optional ridge, solved through the normal equations (Cholesky).
export function lstsq(X, y, { ridge = 0, weights = null } = {}) {
  const G = gram(X, weights);
  const b = xty(X, y, weights);
  return solveSPD(G, b, ridge).x;
}

// ---------------------------------------------------------------------------------------------
// Column statistics and distances
// ---------------------------------------------------------------------------------------------
export function colMeans(X) {
  const d = X[0].length;
  const mu = new Float64Array(d);
  for (const r of X) for (let j = 0; j < d; j++) mu[j] += r[j];
  for (let j = 0; j < d; j++) mu[j] /= X.length;
  return mu;
}

export function colStds(X, mu = colMeans(X), ddof = 0) {
  const d = X[0].length;
  const v = new Float64Array(d);
  for (const r of X) for (let j = 0; j < d; j++) v[j] += (r[j] - mu[j]) ** 2;
  return Float64Array.from(v, (s) => Math.sqrt(s / Math.max(1, X.length - ddof)));
}

export function covariance(X, ddof = 1) {
  const mu = colMeans(X);
  const d = mu.length;
  const C = zeros(d, d);
  for (const r of X) {
    for (let i = 0; i < d; i++) {
      const a = r[i] - mu[i];
      for (let j = i; j < d; j++) C[i][j] += a * (r[j] - mu[j]);
    }
  }
  const den = Math.max(1, X.length - ddof);
  for (let i = 0; i < d; i++)
    for (let j = i; j < d; j++) {
      C[i][j] /= den;
      C[j][i] = C[i][j];
    }
  return { mean: mu, cov: C };
}

export function sqDist(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return s;
}

export function pairwiseSqDist(A, B = A) {
  const out = zeros(A.length, B.length);
  const sameSet = A === B;
  for (let i = 0; i < A.length; i++) {
    for (let j = sameSet ? i : 0; j < B.length; j++) {
      const d = sqDist(A[i], B[j]);
      out[i][j] = d;
      if (sameSet) out[j][i] = d;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Descriptive statistics on plain number arrays
// ---------------------------------------------------------------------------------------------
export const sum = (a) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s;
};
export const mean = (a) => (a.length ? sum(a) / a.length : NaN);

export function variance(a, ddof = 1) {
  if (a.length <= ddof) return 0;
  const m = mean(a);
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - m) ** 2;
  return s / (a.length - ddof);
}

export const std = (a, ddof = 1) => Math.sqrt(variance(a, ddof));

export function quantileSorted(sorted, p) {
  if (!sorted.length) return NaN;
  const h = (sorted.length - 1) * p;
  const lo = Math.floor(h);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (h - lo) * (sorted[hi] - sorted[lo]);
}

export function quantile(a, p) {
  const s = Float64Array.from(a).sort();
  return quantileSorted(s, p);
}

export const median = (a) => quantile(a, 0.5);

export function mad(a) {
  const m = median(a);
  return median(Array.from(a, (x) => Math.abs(x - m)));
}

export function skewness(a) {
  const n = a.length;
  if (n < 3) return 0;
  const m = mean(a);
  const s = std(a, 0);
  if (s === 0) return 0;
  let t = 0;
  for (const x of a) t += ((x - m) / s) ** 3;
  return t / n;
}

export function kurtosis(a) {
  const n = a.length;
  if (n < 4) return 0;
  const m = mean(a);
  const s = std(a, 0);
  if (s === 0) return 0;
  let t = 0;
  for (const x of a) t += ((x - m) / s) ** 4;
  return t / n - 3;
}

export function minMax(a) {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < a.length; i++) {
    if (a[i] < lo) lo = a[i];
    if (a[i] > hi) hi = a[i];
  }
  return [lo, hi];
}

export function pearson(x, y) {
  const n = x.length;
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    const a = x[i] - mx;
    const b = y[i] - my;
    sxy += a * b;
    sxx += a * a;
    syy += b * b;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
}

// Average ranks (ties share the mean rank), 1-based.
export function ranks(a) {
  const idx = Array.from({ length: a.length }, (_, i) => i).sort((p, q) => a[p] - a[q]);
  const r = new Float64Array(a.length);
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[i]]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k]] = avg;
    i = j + 1;
  }
  return r;
}

export const spearman = (x, y) => pearson(ranks(x), ranks(y));

export const argmax = (a) => {
  let b = 0;
  for (let i = 1; i < a.length; i++) if (a[i] > a[b]) b = i;
  return b;
};
export const argmin = (a) => {
  let b = 0;
  for (let i = 1; i < a.length; i++) if (a[i] < a[b]) b = i;
  return b;
};
export const argsort = (a, desc = false) =>
  Array.from({ length: a.length }, (_, i) => i).sort((p, q) => (desc ? a[q] - a[p] : a[p] - a[q]));

export function logSumExp(a) {
  let mx = -Infinity;
  for (let i = 0; i < a.length; i++) if (a[i] > mx) mx = a[i];
  if (!Number.isFinite(mx)) return mx;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.exp(a[i] - mx);
  return mx + Math.log(s);
}

export function softmax(a) {
  let mx = -Infinity;
  for (let i = 0; i < a.length; i++) if (a[i] > mx) mx = a[i];
  const out = new Float64Array(a.length);
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    out[i] = Math.exp(a[i] - mx);
    s += out[i];
  }
  for (let i = 0; i < a.length; i++) out[i] /= s;
  return out;
}

export const sigmoid = (z) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
export const clip = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);

export function linspace(a, b, n) {
  if (n === 1) return [a];
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
}

export function cumsum(a) {
  const out = new Float64Array(a.length);
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    s += a[i];
    out[i] = s;
  }
  return out;
}

export function histogram(a, bins = 20, range = null) {
  const [lo, hi] = range || minMax(a);
  const width = hi > lo ? (hi - lo) / bins : 1;
  const counts = new Array(bins).fill(0);
  for (const x of a) {
    if (!Number.isFinite(x)) continue;
    counts[Math.min(bins - 1, Math.max(0, Math.floor((x - lo) / width)))]++;
  }
  return { edges: Array.from({ length: bins + 1 }, (_, i) => lo + i * width), counts };
}

export const round = (x, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);
