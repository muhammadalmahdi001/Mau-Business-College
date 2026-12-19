// Support vector classifier: LIBSVM-style SMO with second-order working-set selection, linear / RBF / polynomial
// kernels, per-sample box constraints (class weights), one-vs-one multiclass, and Platt-scaled probabilities.
import { colStds, mean, argmax, sqDist, sigmoid } from "./linalg.mjs";
import { f64ToB64, b64ToF64 } from "./codec.mjs";
import { DataError } from "./dataset.mjs";

const TAU = 1e-12;

export function makeKernel({ kernel = "rbf", gamma = 0.1, degree = 3, coef0 = 0 }) {
  if (kernel === "linear")
    return (a, b) => {
      let s = 0;
      for (let i = 0; i < a.length; i++) s += a[i] * b[i];
      return s;
    };
  if (kernel === "rbf") return (a, b) => Math.exp(-gamma * sqDist(a, b));
  if (kernel === "poly")
    return (a, b) => {
      let s = 0;
      for (let i = 0; i < a.length; i++) s += a[i] * b[i];
      return (gamma * s + coef0) ** degree;
    };
  throw new DataError(`Unknown kernel "${kernel}". Choose linear, rbf or poly.`);
}

// Solve one binary problem. y in {-1, +1}. Returns support-vector coefficients and the bias.
function smo(
  X,
  y,
  Cvec,
  kfn,
  { tol = 1e-3, maxIter = 200000, cacheRows = 400, shouldStop = null },
) {
  const n = X.length;
  const alpha = new Float64Array(n);
  const G = new Float64Array(n).fill(-1);
  const diag = Float64Array.from(X, (r) => kfn(r, r));
  const cache = new Map();
  const full = n <= 2500;
  let fullMatrix = null;
  if (full) {
    fullMatrix = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < n; i++)
      for (let j = i; j < n; j++) {
        const v = kfn(X[i], X[j]);
        fullMatrix[i][j] = v;
        fullMatrix[j][i] = v;
      }
  }
  const row = (i) => {
    if (fullMatrix) return fullMatrix[i];
    let r = cache.get(i);
    if (r) {
      cache.delete(i);
      cache.set(i, r);
      return r;
    }
    r = new Float64Array(n);
    for (let j = 0; j < n; j++) r[j] = kfn(X[i], X[j]);
    cache.set(i, r);
    if (cache.size > cacheRows) cache.delete(cache.keys().next().value);
    return r;
  };
  let iter = 0;
  let gap = Infinity;
  for (; iter < maxIter; iter++) {
    if (shouldStop && iter % 200 === 0 && shouldStop()) break;
    let i = -1;
    let m = -Infinity;
    let M = Infinity;
    for (let t = 0; t < n; t++) {
      const up = (y[t] === 1 && alpha[t] < Cvec[t]) || (y[t] === -1 && alpha[t] > 0);
      const low = (y[t] === 1 && alpha[t] > 0) || (y[t] === -1 && alpha[t] < Cvec[t]);
      const v = -y[t] * G[t];
      if (up && v > m) {
        m = v;
        i = t;
      }
      if (low && v < M) M = v;
    }
    gap = m - M;
    if (i === -1 || gap < tol) break;
    const Ki = row(i);
    let j = -1;
    let bestObj = Infinity;
    for (let t = 0; t < n; t++) {
      const low = (y[t] === 1 && alpha[t] > 0) || (y[t] === -1 && alpha[t] < Cvec[t]);
      if (!low) continue;
      const b = m + y[t] * G[t];
      if (b <= 0) continue;
      let a = diag[i] + diag[t] - 2 * Ki[t];
      if (a <= 0) a = TAU;
      const obj = -(b * b) / a;
      if (obj < bestObj) {
        bestObj = obj;
        j = t;
      }
    }
    if (j === -1) break;
    const Kj = row(j);
    const Ci = Cvec[i];
    const Cj = Cvec[j];
    const oldAi = alpha[i];
    const oldAj = alpha[j];
    let quad = diag[i] + diag[j] - 2 * Ki[j];
    if (quad <= 0) quad = TAU;
    if (y[i] !== y[j]) {
      const delta = (-G[i] - G[j]) / quad;
      const diff = alpha[i] - alpha[j];
      alpha[i] += delta;
      alpha[j] += delta;
      if (diff > 0) {
        if (alpha[j] < 0) {
          alpha[j] = 0;
          alpha[i] = diff;
        }
      } else if (alpha[i] < 0) {
        alpha[i] = 0;
        alpha[j] = -diff;
      }
      if (diff > Ci - Cj) {
        if (alpha[i] > Ci) {
          alpha[i] = Ci;
          alpha[j] = Ci - diff;
        }
      } else if (alpha[j] > Cj) {
        alpha[j] = Cj;
        alpha[i] = Cj + diff;
      }
    } else {
      const delta = (G[i] - G[j]) / quad;
      const sum = alpha[i] + alpha[j];
      alpha[i] -= delta;
      alpha[j] += delta;
      if (sum > Ci) {
        if (alpha[i] > Ci) {
          alpha[i] = Ci;
          alpha[j] = sum - Ci;
        }
      } else if (alpha[j] < 0) {
        alpha[j] = 0;
        alpha[i] = sum;
      }
      if (sum > Cj) {
        if (alpha[j] > Cj) {
          alpha[j] = Cj;
          alpha[i] = sum - Cj;
        }
      } else if (alpha[i] < 0) {
        alpha[i] = 0;
        alpha[j] = sum;
      }
    }
    const dAi = alpha[i] - oldAi;
    const dAj = alpha[j] - oldAj;
    for (let t = 0; t < n; t++) G[t] += y[t] * (y[i] * Ki[t] * dAi + y[j] * Kj[t] * dAj);
  }
  // Bias from free support vectors, or from the violating-pair bounds when none are free.
  let sumFree = 0;
  let nFree = 0;
  let ub = Infinity;
  let lb = -Infinity;
  for (let t = 0; t < n; t++) {
    const r = -y[t] * G[t];
    if (alpha[t] > 1e-12 && alpha[t] < Cvec[t] - 1e-12) {
      sumFree += r;
      nFree++;
    } else {
      const up = (y[t] === 1 && alpha[t] < Cvec[t]) || (y[t] === -1 && alpha[t] > 0);
      if (up) lb = Math.max(lb, r);
      else ub = Math.min(ub, r);
    }
  }
  const bias = nFree
    ? sumFree / nFree
    : Number.isFinite(ub) && Number.isFinite(lb)
      ? (ub + lb) / 2
      : Number.isFinite(ub)
        ? ub
        : Number.isFinite(lb)
          ? lb
          : 0;
  const sv = [];
  for (let t = 0; t < n; t++) if (alpha[t] > 1e-12) sv.push({ index: t, coef: alpha[t] * y[t] });
  return { sv, bias, iterations: iter, gap, converged: gap < tol };
}

// Platt scaling: fit p = 1 / (1 + exp(A f + B)) by damped Newton on the regularised targets of Lin, Lin and Weng.
export function fitPlatt(f, y) {
  const n = f.length;
  const pos = y.reduce((s, v) => s + (v === 1 ? 1 : 0), 0);
  const neg = n - pos;
  const hiT = (pos + 1) / (pos + 2);
  const loT = 1 / (neg + 2);
  const t = Float64Array.from(y, (v) => (v === 1 ? hiT : loT));
  let A = 0;
  let B = Math.log((neg + 1) / (pos + 1));
  const fval = (a, b) => {
    let s = 0;
    for (let i = 0; i < n; i++) {
      const z = f[i] * a + b;
      s += z >= 0 ? t[i] * z + Math.log1p(Math.exp(-z)) : (t[i] - 1) * z + Math.log1p(Math.exp(z));
    }
    return s;
  };
  let cur = fval(A, B);
  for (let it = 0; it < 100; it++) {
    let h11 = 1e-12;
    let h22 = 1e-12;
    let h21 = 0;
    let g1 = 0;
    let g2 = 0;
    for (let i = 0; i < n; i++) {
      const z = f[i] * A + B;
      const p = z >= 0 ? Math.exp(-z) / (1 + Math.exp(-z)) : 1 / (1 + Math.exp(z));
      const q = 1 - p;
      const d2 = p * q;
      h11 += f[i] * f[i] * d2;
      h22 += d2;
      h21 += f[i] * d2;
      const d1 = t[i] - p;
      g1 += f[i] * d1;
      g2 += d1;
    }
    if (Math.abs(g1) < 1e-6 && Math.abs(g2) < 1e-6) break;
    const det = h11 * h22 - h21 * h21;
    const dA = -(h22 * g1 - h21 * g2) / det;
    const dB = -(-h21 * g1 + h11 * g2) / det;
    const gd = g1 * dA + g2 * dB;
    let step = 1;
    let improved = false;
    while (step >= 1e-10) {
      const nf = fval(A + step * dA, B + step * dB);
      if (nf < cur + 1e-4 * step * gd) {
        A += step * dA;
        B += step * dB;
        cur = nf;
        improved = true;
        break;
      }
      step /= 2;
    }
    if (!improved) break;
  }
  return { A, B };
}

export class SVC {
  constructor({
    C = 1,
    kernel = "rbf",
    gamma = "scale",
    degree = 3,
    coef0 = 0,
    tol = 1e-3,
    maxIter = 200000,
    classWeight = null,
    probability = true,
  } = {}) {
    Object.assign(this, {
      C,
      kernel,
      gamma,
      degree,
      coef0,
      tol,
      maxIter,
      classWeight,
      probability,
    });
    this.type = "svm";
    this.task = "classification";
  }

  fit(X, y, { nClasses = null, shouldStop = null, onProgress = null } = {}) {
    const n = X.length;
    const d = X[0].length;
    if (n > 8000)
      throw new DataError(
        "The SVM trainer is limited to 8000 rows; sample the data or use a linear model / boosted trees.",
      );
    const K = nClasses || Math.max(...y) + 1;
    this.nClasses = K;
    this.nFeatures = d;
    let gammaValue = this.gamma;
    if (gammaValue === "scale") {
      const v = mean(Array.from(colStds(X), (s) => s * s));
      gammaValue = 1 / (d * (v || 1));
    } else if (gammaValue === "auto") gammaValue = 1 / d;
    this.gammaValue = gammaValue;
    const kfn = makeKernel({
      kernel: this.kernel,
      gamma: gammaValue,
      degree: this.degree,
      coef0: this.coef0,
    });
    this.kfn = kfn;
    const counts = new Array(K).fill(0);
    for (const c of y) counts[c]++;
    const cw = (c) =>
      this.classWeight === "balanced" ? n / (K * counts[c]) : (this.classWeight?.[c] ?? 1);
    this.machines = [];
    const pairs = [];
    for (let a = 0; a < K; a++) for (let b = a + 1; b < K; b++) pairs.push([a, b]);
    pairs.forEach(([a, b], pi) => {
      const idx = [];
      for (let i = 0; i < n; i++) if (y[i] === a || y[i] === b) idx.push(i);
      const Xp = idx.map((i) => X[i]);
      const yp = Int8Array.from(idx, (i) => (y[i] === b ? 1 : -1));
      const Cvec = Float64Array.from(idx, (i) => this.C * cw(y[i]));
      const res = smo(Xp, yp, Cvec, kfn, { tol: this.tol, maxIter: this.maxIter, shouldStop });
      const svRows = res.sv.map((s) => Float64Array.from(Xp[s.index]));
      const machine = {
        a,
        b,
        bias: res.bias,
        coef: Float64Array.from(res.sv, (s) => s.coef),
        sv: svRows,
        iterations: res.iterations,
        converged: res.converged,
        platt: null,
      };
      if (this.probability) {
        const f = Xp.map((r) => this.decisionOne(machine, r));
        machine.platt = fitPlatt(f, yp);
      }
      this.machines.push(machine);
      onProgress?.({
        pair: pi + 1,
        of: pairs.length,
        supportVectors: svRows.length,
        iterations: res.iterations,
      });
    });
    return this;
  }

  decisionOne(m, row) {
    let s = m.bias;
    for (let i = 0; i < m.sv.length; i++) s += m.coef[i] * this.kfn(m.sv[i], row);
    return s;
  }

  // Signed distance-like score for each class pair (positive favours the higher-numbered class).
  decision(X) {
    return X.map((r) => Float64Array.from(this.machines, (m) => this.decisionOne(m, r)));
  }

  predict(X) {
    const K = this.nClasses;
    return Int32Array.from(X, (row) => {
      const votes = new Float64Array(K);
      for (const m of this.machines) {
        const f = this.decisionOne(m, row);
        votes[f > 0 ? m.b : m.a] += 1 + Math.min(0.5, Math.abs(f) * 1e-3);
      }
      return argmax(votes);
    });
  }

  predictProba(X) {
    if (!this.probability)
      throw new DataError("Train with probability = true to get probabilities");
    const K = this.nClasses;
    return X.map((row) => {
      const p = new Float64Array(K);
      let pairsSeen = 0;
      for (const m of this.machines) {
        const f = this.decisionOne(m, row);
        const pb = 1 / (1 + Math.exp(m.platt.A * f + m.platt.B));
        const pbc = Math.min(1 - 1e-7, Math.max(1e-7, pb));
        p[m.b] += pbc;
        p[m.a] += 1 - pbc;
        pairsSeen++;
      }
      const s = p.reduce((q, v) => q + v, 0) || 1;
      return p.map((v) => (v / s) * (pairsSeen ? 1 : 1));
    });
  }

  get supportVectorCount() {
    return this.machines.reduce((s, m) => s + m.sv.length, 0);
  }

  toJSON() {
    return {
      type: "svm",
      C: this.C,
      kernel: this.kernel,
      gammaValue: this.gammaValue,
      degree: this.degree,
      coef0: this.coef0,
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      probability: this.probability,
      machines: this.machines.map((m) => ({
        a: m.a,
        b: m.b,
        bias: m.bias,
        coef: f64ToB64(m.coef),
        sv: m.sv.map(f64ToB64),
        platt: m.platt,
        converged: m.converged,
      })),
    };
  }

  static fromJSON(j) {
    const m = new SVC({
      C: j.C,
      kernel: j.kernel,
      degree: j.degree,
      coef0: j.coef0,
      probability: j.probability,
    });
    m.gammaValue = j.gammaValue;
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.kfn = makeKernel({ kernel: j.kernel, gamma: j.gammaValue, degree: j.degree, coef0: j.coef0 });
    m.machines = j.machines.map((q) => ({
      a: q.a,
      b: q.b,
      bias: q.bias,
      coef: b64ToF64(q.coef),
      sv: q.sv.map(b64ToF64),
      platt: q.platt,
      converged: q.converged,
    }));
    return m;
  }
}

export { sigmoid };
