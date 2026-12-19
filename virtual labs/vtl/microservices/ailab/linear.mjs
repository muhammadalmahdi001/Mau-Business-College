// Linear models: OLS / ridge / lasso / elastic-net (closed form and coordinate descent, with regularisation paths and
// full OLS inference), and logistic regression (binary and multinomial) with L2 (L-BFGS) or L1 (FISTA) penalties.
import {
  zeros,
  gram,
  xty,
  solveSPD,
  inverse,
  colMeans,
  colStds,
  sigmoid,
  softmax,
  argmax,
  mean,
  round,
  clone,
} from "./linalg.mjs";
import { lbfgs } from "./optim.mjs";
import { tTwoSided, tinv, fsf } from "./special.mjs";
import { f64ToB64, b64ToF64 } from "./codec.mjs";
import { DataError } from "./dataset.mjs";

const soft = (z, g) => (z > g ? z - g : z < -g ? z + g : 0);

function weightedStandardize(X, w) {
  const n = X.length;
  const d = X[0].length;
  const wsum = w ? w.reduce((s, v) => s + v, 0) : n;
  const mu = new Float64Array(d);
  for (let i = 0; i < n; i++) {
    const wi = w ? w[i] : 1;
    for (let j = 0; j < d; j++) mu[j] += wi * X[i][j];
  }
  for (let j = 0; j < d; j++) mu[j] /= wsum;
  const sd = new Float64Array(d);
  for (let i = 0; i < n; i++) {
    const wi = w ? w[i] : 1;
    for (let j = 0; j < d; j++) sd[j] += wi * (X[i][j] - mu[j]) ** 2;
  }
  for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j] / wsum) || 1;
  const Z = X.map((r) => Float64Array.from(r, (v, j) => (v - mu[j]) / sd[j]));
  return { Z, mu, sd, wsum };
}

export class LinearModel {
  constructor({
    penalty = "none",
    alpha = 1,
    l1Ratio = 0.5,
    fitIntercept = true,
    maxIter = 2000,
    tol = 1e-8,
  } = {}) {
    if (!["none", "ridge", "lasso", "elasticnet"].includes(penalty))
      throw new DataError(`Unknown penalty "${penalty}"`);
    Object.assign(this, {
      penalty,
      alpha,
      l1Ratio: penalty === "lasso" ? 1 : penalty === "ridge" ? 0 : l1Ratio,
      fitIntercept,
      maxIter,
      tol,
    });
    this.type = "linear";
    this.task = "regression";
  }

  fit(X, y, { sampleWeight = null, onIter = null } = {}) {
    const n = X.length;
    const d = X[0].length;
    const w = sampleWeight;
    const { Z, mu, sd, wsum } = weightedStandardize(X, w);
    let ym = 0;
    if (this.fitIntercept) {
      for (let i = 0; i < n; i++) ym += (w ? w[i] : 1) * y[i];
      ym /= wsum;
    }
    const yc = Float64Array.from(y, (v) => v - ym);
    let beta;
    this.nIter = 0;
    this.converged = true;
    if (this.penalty === "none" || this.penalty === "ridge") {
      const G = gram(Z, w);
      const b = xty(Z, yc, w);
      const lambda = this.penalty === "ridge" ? this.alpha * wsum : 0;
      beta = solveSPD(G, b, lambda).x;
    } else {
      const res = this.coordinateDescent(Z, yc, w, wsum, new Float64Array(d), this.alpha, onIter);
      beta = res.beta;
      this.nIter = res.iterations;
      this.converged = res.converged;
    }
    this.finish(beta, mu, sd, ym, d);
    this.nTrain = n;
    this.trainFeatureMeans = Array.from(mu);
    this._fitStats = { Z, w, wsum, y, X };
    return this;
  }

  coordinateDescent(Z, yc, w, wsum, beta0, alpha, onIter) {
    const n = Z.length;
    const d = Z[0].length;
    const beta = Float64Array.from(beta0);
    const resid = Float64Array.from(yc);
    for (let i = 0; i < n; i++) for (let j = 0; j < d; j++) resid[i] -= Z[i][j] * beta[j];
    const l1 = alpha * this.l1Ratio;
    const l2 = alpha * (1 - this.l1Ratio);
    const norms = new Float64Array(d);
    for (let j = 0; j < d; j++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += (w ? w[i] : 1) * Z[i][j] ** 2;
      norms[j] = s / wsum;
    }
    let iterations = 0;
    let converged = false;
    for (; iterations < this.maxIter; iterations++) {
      let maxDelta = 0;
      for (let j = 0; j < d; j++) {
        if (norms[j] === 0) continue;
        let rho = 0;
        for (let i = 0; i < n; i++) rho += (w ? w[i] : 1) * Z[i][j] * resid[i];
        rho = rho / wsum + norms[j] * beta[j];
        const next = soft(rho, l1) / (norms[j] + l2);
        const delta = next - beta[j];
        if (delta !== 0) {
          for (let i = 0; i < n; i++) resid[i] -= Z[i][j] * delta;
          beta[j] = next;
        }
        maxDelta = Math.max(maxDelta, Math.abs(delta) * Math.sqrt(norms[j]));
      }
      if (onIter && iterations % 10 === 0) onIter({ iter: iterations, maxDelta });
      if (maxDelta < this.tol) {
        converged = true;
        break;
      }
    }
    return { beta, iterations: iterations + 1, converged };
  }

  finish(beta, mu, sd, ym, d) {
    this.coef = Float64Array.from(beta, (b, j) => b / sd[j]);
    let shift = 0;
    for (let j = 0; j < d; j++) shift += this.coef[j] * mu[j];
    this.intercept = this.fitIntercept ? ym - shift : 0;
    this.nFeatures = d;
  }

  predict(X) {
    return X.map((r) => {
      let s = this.intercept;
      for (let j = 0; j < this.nFeatures; j++) s += this.coef[j] * r[j];
      return s;
    });
  }

  // Standard errors, t-tests, intervals, F test and information criteria for an unpenalised fit.
  summary(featureNames = null) {
    if (this.penalty !== "none")
      throw new DataError(
        'Coefficient significance is only defined for an unpenalised fit (penalty "none").',
      );
    const { X, y, w } = this._fitStats;
    const n = X.length;
    const p = this.nFeatures + (this.fitIntercept ? 1 : 0);
    if (n <= p)
      throw new DataError(
        `Need more rows (${n}) than parameters (${p}) to compute standard errors`,
      );
    const design = X.map((r) => (this.fitIntercept ? Float64Array.from([1, ...r]) : r));
    const XtXinv = inverse(gram(design, w));
    const pred = this.predict(X);
    let rss = 0;
    let tss = 0;
    const ybar = mean(Array.from(y));
    for (let i = 0; i < n; i++) {
      rss += (w ? w[i] : 1) * (y[i] - pred[i]) ** 2;
      tss += (w ? w[i] : 1) * (y[i] - ybar) ** 2;
    }
    const dof = n - p;
    const sigma2 = rss / dof;
    const tcrit = tinv(0.975, dof);
    const values = this.fitIntercept ? [this.intercept, ...this.coef] : Array.from(this.coef);
    const names = this.fitIntercept
      ? ["(intercept)", ...(featureNames || this.coef.map((_, j) => `x${j + 1}`))]
      : featureNames || this.coef.map((_, j) => `x${j + 1}`);
    const rows = values.map((b, k) => {
      const se = Math.sqrt(Math.max(0, sigma2 * XtXinv[k][k]));
      const t = se > 0 ? b / se : 0;
      return {
        term: names[k],
        estimate: b,
        stdError: se,
        t,
        p: tTwoSided(t, dof),
        ciLow: b - tcrit * se,
        ciHigh: b + tcrit * se,
      };
    });
    const r2 = tss ? 1 - rss / tss : 0;
    const k = this.nFeatures;
    const F = k > 0 && rss > 0 ? (tss - rss) / k / (rss / dof) : 0;
    const logLik = (-n / 2) * (Math.log(2 * Math.PI) + Math.log(rss / n) + 1);
    return {
      n,
      parameters: p,
      residualDof: dof,
      r2,
      adjustedR2: 1 - ((1 - r2) * (n - 1)) / dof,
      residualStdError: Math.sqrt(sigma2),
      fStatistic: F,
      fP: k > 0 ? fsf(F, k, dof) : 1,
      aic: 2 * p - 2 * logLik,
      bic: p * Math.log(n) - 2 * logLik,
      coefficients: rows,
      vif: this.fitIntercept && k > 1 ? this.vif(featureNames) : null,
    };
  }

  // Variance inflation factors from the inverse correlation matrix of the features.
  vif(featureNames = null) {
    const { X } = this._fitStats;
    const d = this.nFeatures;
    const mu = colMeans(X);
    const sd = colStds(X, mu);
    const C = zeros(d, d);
    for (const r of X)
      for (let i = 0; i < d; i++)
        for (let j = i; j < d; j++)
          C[i][j] += (((r[i] - mu[i]) / (sd[i] || 1)) * ((r[j] - mu[j]) / (sd[j] || 1))) / X.length;
    for (let i = 0; i < d; i++) for (let j = 0; j < i; j++) C[i][j] = C[j][i];
    let inv;
    try {
      inv = inverse(C);
    } catch {
      return null;
    }
    return Array.from({ length: d }, (_, j) => ({
      feature: featureNames?.[j] || `x${j + 1}`,
      vif: inv[j][j],
    }));
  }

  featureImportance() {
    const sd = this._fitStats ? colStds(this._fitStats.X) : null;
    const raw = Array.from(this.coef, (c, j) => Math.abs(c) * (sd ? sd[j] : 1));
    const total = raw.reduce((s, v) => s + v, 0) || 1;
    return raw.map((v) => v / total);
  }

  toJSON() {
    return {
      type: "linear",
      penalty: this.penalty,
      alpha: this.alpha,
      l1Ratio: this.l1Ratio,
      fitIntercept: this.fitIntercept,
      coef: f64ToB64(this.coef),
      intercept: this.intercept,
      nFeatures: this.nFeatures,
      importance: this._fitStats ? this.featureImportance() : null,
    };
  }

  static fromJSON(j) {
    const m = new LinearModel({
      penalty: j.penalty,
      alpha: j.alpha,
      l1Ratio: j.l1Ratio,
      fitIntercept: j.fitIntercept,
    });
    m.coef = b64ToF64(j.coef);
    m.intercept = j.intercept;
    m.nFeatures = j.nFeatures;
    m.savedImportance = j.importance;
    if (j.importance) m.featureImportance = () => j.importance;
    return m;
  }
}

// Regularisation path: the lasso / elastic-net solution for a decreasing grid of penalties, warm-started.
export function regularizationPath(
  X,
  y,
  { l1Ratio = 1, nAlphas = 30, ratio = 1e-3, maxIter = 1000 } = {},
) {
  const n = X.length;
  const d = X[0].length;
  const { Z, mu, sd } = weightedStandardize(X, null);
  const ym = mean(Array.from(y));
  const yc = Float64Array.from(y, (v) => v - ym);
  let alphaMax = 0;
  for (let j = 0; j < d; j++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += Z[i][j] * yc[i];
    alphaMax = Math.max(alphaMax, Math.abs(s) / n);
  }
  alphaMax = alphaMax / Math.max(l1Ratio, 1e-3);
  const alphas = Array.from({ length: nAlphas }, (_, k) => alphaMax * ratio ** (k / (nAlphas - 1)));
  const helper = new LinearModel({ penalty: "elasticnet", l1Ratio, maxIter });
  let beta = new Float64Array(d);
  const path = alphas.map((alpha) => {
    const res = helper.coordinateDescent(Z, yc, null, n, beta, alpha, null);
    beta = res.beta;
    const coef = Array.from(beta, (b, j) => b / sd[j]);
    return {
      alpha,
      coef,
      nonzero: coef.filter((c) => c !== 0).length,
      intercept: ym - coef.reduce((s, c, j) => s + c * mu[j], 0),
    };
  });
  return { alphas, path };
}

// ---------------------------------------------------------------------------------------------
// Logistic regression
// ---------------------------------------------------------------------------------------------
export class LogisticRegression {
  constructor({
    penalty = "l2",
    C = 1,
    classWeight = null,
    maxIter = 300,
    tol = 1e-6,
    fitIntercept = true,
  } = {}) {
    if (!["none", "l1", "l2"].includes(penalty))
      throw new DataError(`Unknown penalty "${penalty}"`);
    Object.assign(this, { penalty, C, classWeight, maxIter, tol, fitIntercept });
    this.type = "logistic";
    this.task = "classification";
  }

  fit(X, y, { nClasses = null, sampleWeight = null, onIter = null } = {}) {
    const n = X.length;
    const d = X[0].length;
    const K = nClasses || Math.max(...y) + 1;
    this.nClasses = K;
    this.nFeatures = d;
    const w = new Float64Array(n).fill(1);
    if (sampleWeight) for (let i = 0; i < n; i++) w[i] = sampleWeight[i];
    if (this.classWeight === "balanced") {
      const counts = new Array(K).fill(0);
      for (const c of y) counts[c]++;
      for (let i = 0; i < n; i++) w[i] *= n / (K * counts[y[i]] || 1);
    } else if (this.classWeight && typeof this.classWeight === "object") {
      for (let i = 0; i < n; i++) w[i] *= this.classWeight[y[i]] ?? 1;
    }
    const { Z, mu, sd } = weightedStandardize(X, null);
    const wsum = w.reduce((s, v) => s + v, 0);
    const lambda = this.penalty === "none" ? 0 : 1 / (this.C * wsum);
    const binary = K === 2;
    const P = binary ? 1 : K;
    const size = P * (d + 1);
    const unpack = (v, c) => ({ off: c * (d + 1) });

    const objective = (v) => {
      const g = new Float64Array(size);
      let loss = 0;
      const logits = new Float64Array(P);
      for (let i = 0; i < n; i++) {
        const z = Z[i];
        for (let c = 0; c < P; c++) {
          const { off } = unpack(v, c);
          let s = this.fitIntercept ? v[off + d] : 0;
          for (let j = 0; j < d; j++) s += v[off + j] * z[j];
          logits[c] = s;
        }
        if (binary) {
          const p = sigmoid(logits[0]);
          const yi = y[i] === 1 ? 1 : 0;
          loss +=
            w[i] * (yi === 1 ? -Math.log(Math.max(p, 1e-300)) : -Math.log(Math.max(1 - p, 1e-300)));
          const err = w[i] * (p - yi);
          for (let j = 0; j < d; j++) g[j] += err * z[j];
          if (this.fitIntercept) g[d] += err;
        } else {
          const p = softmax(logits);
          loss -= w[i] * Math.log(Math.max(p[y[i]], 1e-300));
          for (let c = 0; c < P; c++) {
            const err = w[i] * (p[c] - (y[i] === c ? 1 : 0));
            const { off } = unpack(v, c);
            for (let j = 0; j < d; j++) g[off + j] += err * z[j];
            if (this.fitIntercept) g[off + d] += err;
          }
        }
      }
      loss /= wsum;
      for (let k = 0; k < size; k++) g[k] /= wsum;
      return { loss, g };
    };

    const l2Term = (v) => {
      const g = new Float64Array(size);
      let pen = 0;
      for (let c = 0; c < P; c++)
        for (let j = 0; j < d; j++) {
          const k = c * (d + 1) + j;
          pen += 0.5 * lambda * v[k] * v[k];
          g[k] = lambda * v[k];
        }
      return { pen, g };
    };

    let v = new Float64Array(size);
    this.history = [];
    if (this.penalty === "l1") {
      // FISTA with backtracking on the smooth part; soft-thresholding handles the L1 term.
      let x = new Float64Array(size);
      let yv = Float64Array.from(x);
      let t = 1;
      let step = 1;
      let iterations = 0;
      this.converged = false;
      for (; iterations < this.maxIter; iterations++) {
        const { loss, g } = objective(yv);
        let xn;
        for (let bt = 0; bt < 40; bt++) {
          xn = new Float64Array(size);
          for (let k = 0; k < size; k++) {
            const isBias = k % (d + 1) === d;
            const cand = yv[k] - step * g[k];
            xn[k] = isBias ? cand : soft(cand, step * lambda);
          }
          const { loss: ln } = objective(xn);
          let quad = loss;
          for (let k = 0; k < size; k++) {
            const dlt = xn[k] - yv[k];
            quad += g[k] * dlt + (dlt * dlt) / (2 * step);
          }
          if (ln <= quad + 1e-12) break;
          step *= 0.5;
        }
        const tn = (1 + Math.sqrt(1 + 4 * t * t)) / 2;
        let delta = 0;
        const next = new Float64Array(size);
        for (let k = 0; k < size; k++) {
          next[k] = xn[k] + ((t - 1) / tn) * (xn[k] - x[k]);
          delta = Math.max(delta, Math.abs(xn[k] - x[k]));
        }
        x = xn;
        yv = next;
        t = tn;
        const fx =
          objective(x).loss +
          lambda * x.reduce((s, val, k) => s + (k % (d + 1) === d ? 0 : Math.abs(val)), 0);
        this.history.push(fx);
        if (onIter && iterations % 5 === 0) onIter({ iter: iterations, loss: fx });
        if (delta < this.tol) {
          this.converged = true;
          break;
        }
      }
      v = x;
      this.nIter = iterations + 1;
    } else {
      const fn = (vec) => {
        const { loss, g } = objective(vec);
        const { pen, g: gp } = l2Term(vec);
        for (let k = 0; k < size; k++) g[k] += gp[k];
        return { f: loss + pen, g };
      };
      const res = lbfgs(fn, v, {
        maxIter: this.maxIter,
        gtol: this.tol,
        onIter: (s) => {
          this.history.push(s.f);
          if (onIter && s.iter % 5 === 0) onIter({ iter: s.iter, loss: s.f });
        },
      });
      v = res.x;
      this.nIter = res.iterations;
      this.converged = res.converged;
    }

    this.W = [];
    this.b = new Float64Array(P);
    for (let c = 0; c < P; c++) {
      const off = c * (d + 1);
      const coef = Float64Array.from({ length: d }, (_, j) => v[off + j] / sd[j]);
      let shift = 0;
      for (let j = 0; j < d; j++) shift += coef[j] * mu[j];
      this.W.push(coef);
      this.b[c] = (this.fitIntercept ? v[off + d] : 0) - shift;
    }
    this.finalLoss = this.history.at(-1) ?? null;
    this.sd = sd;
    return this;
  }

  decision(X) {
    return X.map((r) => {
      const out = new Float64Array(this.W.length);
      for (let c = 0; c < this.W.length; c++) {
        let s = this.b[c];
        for (let j = 0; j < this.nFeatures; j++) s += this.W[c][j] * r[j];
        out[c] = s;
      }
      return out;
    });
  }

  predictProba(X) {
    return this.decision(X).map((z) => {
      if (this.nClasses === 2) {
        const p = sigmoid(z[0]);
        return Float64Array.of(1 - p, p);
      }
      return softmax(z);
    });
  }

  predict(X) {
    return Int32Array.from(this.predictProba(X), (p) => argmax(p));
  }

  // Odds ratios per feature (binary): exp(coefficient) for a one-unit increase.
  oddsRatios(featureNames = null) {
    if (this.nClasses !== 2) return null;
    return Array.from(this.W[0], (c, j) => ({
      feature: featureNames?.[j] || `x${j + 1}`,
      coefficient: c,
      oddsRatio: Math.exp(c),
    }));
  }

  featureImportance() {
    const sd = this.sd || new Float64Array(this.nFeatures).fill(1);
    const raw = Array.from({ length: this.nFeatures }, (_, j) =>
      this.W.reduce((s, w) => s + Math.abs(w[j]) * sd[j], 0),
    );
    const total = raw.reduce((s, v) => s + v, 0) || 1;
    return raw.map((v) => v / total);
  }

  toJSON() {
    return {
      type: "logistic",
      penalty: this.penalty,
      C: this.C,
      nClasses: this.nClasses,
      nFeatures: this.nFeatures,
      W: this.W.map(f64ToB64),
      b: f64ToB64(this.b),
      importance: this.featureImportance(),
      nIter: this.nIter,
      converged: this.converged,
    };
  }

  static fromJSON(j) {
    const m = new LogisticRegression({ penalty: j.penalty, C: j.C });
    m.nClasses = j.nClasses;
    m.nFeatures = j.nFeatures;
    m.W = j.W.map(b64ToF64);
    m.b = b64ToF64(j.b);
    m.nIter = j.nIter;
    m.converged = j.converged;
    m.featureImportance = () => j.importance;
    return m;
  }
}

export const nonZeroCount = (coef, eps = 1e-12) =>
  Array.from(coef).filter((c) => Math.abs(c) > eps).length;
export const roundCoef = (coef, d = 4) => Array.from(coef, (c) => round(c, d));
export { clone };
