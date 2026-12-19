// Time-series toolkit: ACF / PACF, Ljung-Box and ADF tests, classical decomposition, Holt-Winters exponential
// smoothing (fitted by Nelder-Mead, simulated prediction intervals), ARIMA(p,d,q) by conditional sum of squares with
// analytic psi-weight intervals and automatic order selection, rolling-origin backtests, anomaly detectors
// (decomposition residuals, EWMA, CUSUM) and change-point detection.
import { Rng } from "./rng.mjs";
import { mean, std, median, mad, quantile, lstsq, gram, inverse, round, sum } from "./linalg.mjs";
import { nelderMead } from "./optim.mjs";
import { chi2sf, tcdf, ninv } from "./special.mjs";
import { DataError } from "./dataset.mjs";

const clean = (x) => {
  const a = Array.from(x, Number);
  if (a.some((v) => !Number.isFinite(v)))
    throw new DataError("The series contains missing or non-finite values; impute them first.");
  return a;
};

export function acf(x, maxLag = 40) {
  const n = x.length;
  const m = mean(x);
  const c0 = x.reduce((s, v) => s + (v - m) ** 2, 0) / n;
  const out = [1];
  for (let k = 1; k <= Math.min(maxLag, n - 1); k++) {
    let s = 0;
    for (let t = k; t < n; t++) s += (x[t] - m) * (x[t - k] - m);
    out.push(c0 ? s / n / c0 : 0);
  }
  return out;
}

// Partial autocorrelations by the Durbin-Levinson recursion.
export function pacf(x, maxLag = 20) {
  const r = acf(x, maxLag);
  const out = [1];
  let phi = [];
  for (let k = 1; k < r.length; k++) {
    let num = r[k];
    let den = 1;
    for (let j = 1; j < k; j++) {
      num -= phi[j - 1] * r[k - j];
      den -= phi[j - 1] * r[j];
    }
    const pk = den ? num / den : 0;
    const next = phi.map((p, j) => p - pk * phi[k - 2 - j]);
    next.push(pk);
    phi = next;
    out.push(pk);
  }
  return out;
}

export function ljungBox(resid, lags = 10, fitDf = 0) {
  const n = resid.length;
  const r = acf(resid, lags);
  let q = 0;
  for (let k = 1; k <= lags; k++) q += r[k] ** 2 / (n - k);
  q *= n * (n + 2);
  return { statistic: q, df: Math.max(1, lags - fitDf), p: chi2sf(q, Math.max(1, lags - fitDf)) };
}

// Augmented Dickey-Fuller test with a constant. Critical values are the asymptotic MacKinnon values.
export function adfTest(series, { maxLag = null } = {}) {
  const x = clean(series);
  const n = x.length;
  if (n < 20) throw new DataError("ADF needs at least 20 observations");
  const p = maxLag ?? Math.min(Math.floor(12 * (n / 100) ** 0.25), Math.floor(n / 5));
  const dy = x.slice(1).map((v, i) => v - x[i]);
  let best = null;
  for (let lag = 0; lag <= p; lag++) {
    const rows = [];
    const ys = [];
    for (let t = lag; t < dy.length; t++) {
      const row = [1, x[t]];
      for (let i = 1; i <= lag; i++) row.push(dy[t - i]);
      rows.push(Float64Array.from(row));
      ys.push(dy[t]);
    }
    const beta = lstsq(rows, ys);
    let rss = 0;
    rows.forEach((r, i) => {
      let f = 0;
      for (let j = 0; j < r.length; j++) f += beta[j] * r[j];
      rss += (ys[i] - f) ** 2;
    });
    const k = rows[0].length;
    const sigma2 = rss / (rows.length - k);
    const G = gram(rows);
    const ridge = 1e-10 * (G.reduce((acc, r, i) => acc + r[i], 0) || 1);
    let inv;
    try {
      inv = inverse(G.map((r, i) => Float64Array.from(r, (v, j) => (i === j ? v + ridge : v))));
    } catch {
      continue;
    }
    if (!(sigma2 > 1e-24)) continue;
    const t = beta[1] / Math.sqrt(sigma2 * inv[1][1]);
    const aic = rows.length * Math.log(rss / rows.length) + 2 * k;
    if (!best || aic < best.aic) best = { lag, statistic: t, aic, n: rows.length };
  }
  if (!best)
    throw new DataError(
      "The series is (almost) perfectly deterministic, so the ADF regression is degenerate; add noise or use a longer sample.",
    );
  const crit = { "1%": -3.43, "5%": -2.86, "10%": -2.57 };
  return {
    ...best,
    critical: crit,
    stationary: best.statistic < crit["5%"],
    note: "Reject the unit root (series is stationary) when the statistic is below the critical value.",
  };
}

export function difference(x, d = 1, period = 1) {
  let out = Array.from(x);
  for (let i = 0; i < d; i++) out = out.slice(period).map((v, t) => v - out[t]);
  return out;
}

// Classical decomposition with a centred moving-average trend.
export function decompose(series, period, { model = "additive" } = {}) {
  const x = clean(series);
  const n = x.length;
  if (period < 2 || n < 2 * period)
    throw new DataError(`Need at least two full periods (${2 * period} observations) to decompose`);
  const mul = model === "multiplicative";
  if (mul && x.some((v) => v <= 0))
    throw new DataError("Multiplicative decomposition needs strictly positive values");
  const trend = new Array(n).fill(null);
  const half = Math.floor(period / 2);
  for (let t = half; t < n - half; t++) {
    if (period % 2 === 1) trend[t] = mean(x.slice(t - half, t + half + 1));
    else
      trend[t] =
        (0.5 * x[t - half] + sum(x.slice(t - half + 1, t + half)) + 0.5 * x[t + half]) / period;
  }
  const detr = x.map((v, t) => (trend[t] === null ? null : mul ? v / trend[t] : v - trend[t]));
  const seasonal = Array.from({ length: period }, (_, k) =>
    mean(detr.filter((v, t) => v !== null && t % period === k)),
  );
  const adj = mul ? mean(seasonal) : mean(seasonal);
  const idx = seasonal.map((s) => (mul ? s / adj : s - adj));
  const seasonalFull = x.map((_, t) => idx[t % period]);
  const resid = x.map((v, t) =>
    trend[t] === null
      ? null
      : mul
        ? v / (trend[t] * seasonalFull[t])
        : v - trend[t] - seasonalFull[t],
  );
  const rv = resid.filter((v) => v !== null);
  const tv = detr.filter((v) => v !== null);
  const strengthSeason = Math.max(
    0,
    1 - std(rv) ** 2 / (std(rv.map((r, i) => r + (mul ? 0 : seasonalFull[i]))) ** 2 || 1),
  );
  return {
    trend,
    seasonal: seasonalFull,
    seasonalIndices: idx,
    residual: resid,
    model,
    period,
    seasonalStrength: strengthSeason,
    trendStrength: tv.length ? Math.max(0, 1 - std(rv) ** 2 / (std(tv) ** 2 || 1)) : 0,
  };
}

// Dominant period from the autocorrelation function (first prominent peak).
export function detectPeriod(series, maxPeriod = 200) {
  const x = clean(series);
  const r = acf(difference(x, 1), Math.min(maxPeriod, Math.floor(x.length / 2)));
  let best = null;
  for (let k = 2; k < r.length - 1; k++)
    if (r[k] > r[k - 1] && r[k] >= r[k + 1] && r[k] > 0.2 && (!best || r[k] > best.acf + 0.05))
      best = { period: k, acf: r[k] };
  return best;
}

// ---------------------------------------------------------------------------------------------
// Holt-Winters
// ---------------------------------------------------------------------------------------------
export class HoltWinters {
  constructor({
    period = 1,
    trend = "add",
    seasonal = "add",
    damped = false,
    alpha = null,
    beta = null,
    gamma = null,
    phi = null,
  } = {}) {
    Object.assign(this, {
      period,
      trend,
      seasonal: period > 1 ? seasonal : "none",
      damped,
      alpha,
      beta,
      gamma,
      phi,
    });
    this.type = "holtwinters";
  }

  initial(x) {
    const m = this.period;
    const useS = this.seasonal !== "none";
    const level0 = useS ? mean(x.slice(0, m)) : x[0];
    const trend0 =
      this.trend === "none"
        ? 0
        : useS
          ? (mean(x.slice(m, 2 * m)) - mean(x.slice(0, m))) / m
          : x[1] - x[0];
    const seas0 = useS
      ? Array.from({ length: m }, (_, i) =>
          this.seasonal === "mul" ? x[i] / level0 : x[i] - level0,
        )
      : [];
    return { level0, trend0, seas0 };
  }

  run(x, a, b, g, phi, keep = false) {
    const m = this.period;
    const useS = this.seasonal !== "none";
    const useT = this.trend !== "none";
    let { level0: l, trend0: bt, seas0 } = this.initial(x);
    const s = seas0.slice();
    const fitted = [];
    let sse = 0;
    for (let t = 0; t < x.length; t++) {
      const sIdx = t % m;
      const base = l + (useT ? phi * bt : 0);
      const f = useS ? (this.seasonal === "mul" ? base * s[sIdx] : base + s[sIdx]) : base;
      fitted.push(f);
      const e = x[t] - f;
      sse += e * e;
      const lPrev = l;
      const deseason = useS
        ? this.seasonal === "mul"
          ? x[t] / (s[sIdx] || 1e-9)
          : x[t] - s[sIdx]
        : x[t];
      l = a * deseason + (1 - a) * base;
      if (useT) bt = b * (l - lPrev) + (1 - b) * phi * bt;
      if (useS)
        s[sIdx] = g * (this.seasonal === "mul" ? x[t] / (l || 1e-9) : x[t] - l) + (1 - g) * s[sIdx];
    }
    return { sse, fitted, state: { l, bt, s, n: x.length } };
  }

  fit(series) {
    const x = clean(series);
    const m = this.period;
    if (this.seasonal !== "none" && x.length < 2 * m)
      throw new DataError(`Need at least ${2 * m} observations for period ${m}`);
    if (this.seasonal === "mul" && x.some((v) => v <= 0))
      throw new DataError("Multiplicative seasonality needs strictly positive data");
    const useT = this.trend !== "none";
    const useS = this.seasonal !== "none";
    const free = [];
    if (this.alpha === null) free.push("a");
    if (useT && this.beta === null) free.push("b");
    if (useS && this.gamma === null) free.push("g");
    if (useT && this.damped && this.phi === null) free.push("p");
    const fixed = {
      a: this.alpha ?? 0.3,
      b: this.beta ?? 0.1,
      g: this.gamma ?? 0.1,
      p: this.damped ? (this.phi ?? 0.98) : 1,
    };
    const unpack = (v) => {
      const o = { ...fixed };
      free.forEach((k, i) => {
        o[k] = v[i];
      });
      return o;
    };
    const start = free.map((k) => ({ a: 0.4, b: 0.1, g: 0.2, p: 0.95 })[k]);
    const lo = free.map((k) => (k === "p" ? 0.8 : 0.001));
    const hi = free.map((k) => (k === "p" ? 0.999 : 0.999));
    let best = { x: start, f: 0 };
    if (free.length) {
      for (const scale of [1, 0.5]) {
        const res = nelderMead(
          (v) => {
            const p = unpack(v);
            return this.run(x, p.a, p.b, p.g, p.p).sse;
          },
          best.f ? best.x : start.map((v) => v * scale),
          { lo, hi, step: 0.1, maxIter: 400, tol: 1e-10 },
        );
        if (!best.f || res.f < best.f) best = res;
      }
    }
    const p = unpack(best.x);
    this.params = p;
    const out = this.run(x, p.a, p.b, p.g, p.p, true);
    this.fittedValues = out.fitted;
    this.state = out.state;
    this.residuals = x.map((v, t) => v - out.fitted[t]);
    this.sigma = Math.sqrt(out.sse / Math.max(1, x.length - free.length - 2));
    const n = x.length;
    const k = free.length + 2 + (useS ? m : 0);
    this.aic = n * Math.log(out.sse / n || 1e-12) + 2 * k;
    this.aicc = this.aic + (2 * k * (k + 1)) / Math.max(1, n - k - 1);
    this.n = n;
    this.series = x;
    return this;
  }

  point(h) {
    const { l, bt, s, n } = this.state;
    const m = this.period;
    const out = [];
    let damp = 0;
    let phiPow = 1;
    for (let i = 1; i <= h; i++) {
      phiPow *= this.params.p;
      damp += phiPow;
      const base = l + (this.trend === "none" ? 0 : bt * (this.params.p === 1 ? i : damp));
      const sv = this.seasonal === "none" ? null : s[(n + i - 1) % m];
      out.push(this.seasonal === "none" ? base : this.seasonal === "mul" ? base * sv : base + sv);
    }
    return out;
  }

  // Forecast with simulation-based prediction intervals (bootstrapped residuals through the state recursion).
  forecast(h, { level = 0.95, simulations = 400, seed = "hw" } = {}) {
    const mean_ = this.point(h);
    const rng = new Rng(seed);
    const paths = [];
    const { a, b, g, p } = this.params;
    for (let sIdx = 0; sIdx < simulations; sIdx++) {
      let { l, bt } = this.state;
      const s = this.state.s.slice();
      const m = this.period;
      const path = [];
      for (let i = 0; i < h; i++) {
        const k = (this.n + i) % m;
        const base = l + (this.trend === "none" ? 0 : p * bt);
        const f =
          this.seasonal === "none" ? base : this.seasonal === "mul" ? base * s[k] : base + s[k];
        const e = this.residuals[rng.int(0, this.residuals.length - 1)];
        const y = f + e;
        path.push(y);
        const lPrev = l;
        const des =
          this.seasonal === "none" ? y : this.seasonal === "mul" ? y / (s[k] || 1e-9) : y - s[k];
        l = a * des + (1 - a) * base;
        if (this.trend !== "none") bt = b * (l - lPrev) + (1 - b) * p * bt;
        if (this.seasonal !== "none")
          s[k] = g * (this.seasonal === "mul" ? y / (l || 1e-9) : y - l) + (1 - g) * s[k];
      }
      paths.push(path);
    }
    const lowQ = (1 - level) / 2;
    return {
      mean: mean_,
      lower: Array.from({ length: h }, (_, i) =>
        quantile(
          paths.map((p2) => p2[i]),
          lowQ,
        ),
      ),
      upper: Array.from({ length: h }, (_, i) =>
        quantile(
          paths.map((p2) => p2[i]),
          1 - lowQ,
        ),
      ),
      level,
    };
  }
}

// ---------------------------------------------------------------------------------------------
// ARIMA
// ---------------------------------------------------------------------------------------------
export class ARIMA {
  constructor({ p = 1, d = 0, q = 0, includeMean = true } = {}) {
    if (p < 0 || q < 0 || d < 0 || p > 8 || q > 8 || d > 3)
      throw new DataError("Orders must satisfy 0 <= p, q <= 8 and 0 <= d <= 3");
    Object.assign(this, { p, d, q, includeMean: includeMean && d === 0 });
    this.type = "arima";
  }

  // Conditional sum of squares for ARMA(p, q) on the differenced series w (already mean-adjusted).
  css(w, phi, theta) {
    const n = w.length;
    const e = new Array(n).fill(0);
    let sse = 0;
    for (let t = 0; t < n; t++) {
      let pred = 0;
      for (let i = 0; i < this.p; i++) if (t - 1 - i >= 0) pred += phi[i] * w[t - 1 - i];
      for (let j = 0; j < this.q; j++) if (t - 1 - j >= 0) pred += theta[j] * e[t - 1 - j];
      e[t] = t < this.p ? 0 : w[t] - pred;
      if (t >= this.p) sse += e[t] * e[t];
    }
    return { sse, e };
  }

  fit(series) {
    const x = clean(series);
    const n0 = x.length;
    if (n0 < 10 + this.p + this.q + this.d)
      throw new DataError("The series is too short for this order");
    this.original = x;
    const w0 = difference(x, this.d);
    const mu = this.includeMean ? mean(w0) : 0;
    const w = w0.map((v) => v - mu);
    let phi = new Array(this.p).fill(0);
    let theta = new Array(this.q).fill(0);
    if (this.p > 0 && this.q === 0) {
      const rows = [];
      const ys = [];
      for (let t = this.p; t < w.length; t++) {
        rows.push(Float64Array.from({ length: this.p }, (_, i) => w[t - 1 - i]));
        ys.push(w[t]);
      }
      phi = Array.from(lstsq(rows, ys, { ridge: 1e-9 }));
    } else if (this.p + this.q > 0) {
      const init = [...phi, ...theta].map(() => 0.1);
      const res = nelderMead(
        (v) => {
          const ph = v.slice(0, this.p);
          const th = v.slice(this.p);
          if (!this.admissible(ph, th)) return 1e12;
          return this.css(w, ph, th).sse;
        },
        init,
        { step: 0.15, maxIter: 1200, tol: 1e-10 },
      );
      phi = res.x.slice(0, this.p);
      theta = res.x.slice(this.p);
    }
    const { sse, e } = this.css(w, phi, theta);
    const effective = w.length - this.p;
    Object.assign(this, { phi, theta, mu, residuals: e.slice(this.p), w });
    this.sigma2 = sse / Math.max(1, effective - this.p - this.q);
    const k = this.p + this.q + (this.includeMean ? 1 : 0) + 1;
    this.aic = effective * Math.log(sse / effective || 1e-12) + 2 * k;
    this.aicc = this.aic + (2 * k * (k + 1)) / Math.max(1, effective - k - 1);
    this.bic = effective * Math.log(sse / effective || 1e-12) + k * Math.log(effective);
    this.n = n0;
    return this;
  }

  // Stationarity of the AR part and invertibility of the MA part (checked through the companion matrix roots' modulus bound).
  admissible(phi, theta) {
    const stable = (c) => {
      if (!c.length) return true;
      // Schur-Cohn style test through the reflection coefficients (Levinson step-down).
      let a = c.slice();
      for (let k = a.length; k >= 1; k--) {
        const r = a[k - 1];
        if (Math.abs(r) >= 1) return false;
        const next = [];
        for (let i = 0; i < k - 1; i++) next.push((a[i] + r * a[k - 2 - i]) / (1 - r * r));
        a = next;
      }
      return true;
    };
    return stable(phi) && stable(theta.map((t) => -t).map((t) => -t));
  }

  forecast(h, { level = 0.95 } = {}) {
    const w = this.w.slice();
    const e =
      this.residuals.length === w.length - this.p
        ? [...new Array(this.p).fill(0), ...this.residuals]
        : this.residuals;
    const wf = [];
    const ef = e.slice();
    for (let i = 0; i < h; i++) {
      let pred = 0;
      for (let a = 0; a < this.p; a++) pred += this.phi[a] * (w[w.length - 1 - a] ?? 0);
      for (let b = 0; b < this.q; b++) pred += this.theta[b] * (ef[ef.length - 1 - b] ?? 0);
      w.push(pred);
      ef.push(0);
      wf.push(pred + this.mu);
    }
    // Integrate the differenced forecasts back to the original scale.
    let level_ = wf;
    let history = this.original.slice();
    for (let k = this.d; k >= 1; k--) {
      const base = difference(history, k - 1);
      let last = base[base.length - 1];
      level_ = level_.map((v) => {
        last += v;
        return last;
      });
    }
    const mean_ = level_;
    // psi weights of the full (integrated) process give exact interval widths.
    const arFull = this.expandedAr();
    const psi = [1];
    for (let j = 1; j < h; j++) {
      let v = j <= this.q ? this.theta[j - 1] : 0;
      for (let i = 1; i <= Math.min(j, arFull.length); i++) v += arFull[i - 1] * psi[j - i];
      psi.push(v);
    }
    const z = ninv(1 - (1 - level) / 2);
    const lower = [];
    const upper = [];
    let acc = 0;
    for (let i = 0; i < h; i++) {
      acc += psi[i] ** 2;
      const se = Math.sqrt(this.sigma2 * acc);
      lower.push(mean_[i] - z * se);
      upper.push(mean_[i] + z * se);
    }
    return {
      mean: mean_,
      lower,
      upper,
      level,
      se: Array.from({ length: h }, (_, i) =>
        Math.sqrt(this.sigma2 * psi.slice(0, i + 1).reduce((s, v) => s + v * v, 0)),
      ),
    };
  }

  // AR coefficients of phi(B) (1 - B)^d.
  expandedAr() {
    let poly = [1, ...this.phi.map((v) => -v)];
    for (let k = 0; k < this.d; k++) {
      const next = new Array(poly.length + 1).fill(0);
      poly.forEach((c, i) => {
        next[i] += c;
        next[i + 1] -= c;
      });
      poly = next;
    }
    return poly.slice(1).map((c) => -c);
  }

  summary() {
    return {
      order: [this.p, this.d, this.q],
      phi: this.phi,
      theta: this.theta,
      mean: this.mu,
      sigma2: this.sigma2,
      aic: this.aic,
      aicc: this.aicc,
      bic: this.bic,
      ljungBox: ljungBox(
        this.residuals,
        Math.min(20, Math.floor(this.residuals.length / 4)),
        this.p + this.q,
      ),
    };
  }
}

// Choose d with repeated ADF tests, then (p, q) by AICc.
export function autoArima(series, { maxP = 3, maxQ = 2, maxD = 2, onModel = null } = {}) {
  const x = clean(series);
  let d = 0;
  let cur = x;
  while (d < maxD && !adfTest(cur).stationary) {
    cur = difference(cur, 1);
    d++;
  }
  const tried = [];
  let best = null;
  for (let p = 0; p <= maxP; p++) {
    for (let q = 0; q <= maxQ; q++) {
      try {
        const m = new ARIMA({ p, d, q }).fit(x);
        const row = { p, d, q, aicc: m.aicc, aic: m.aic, bic: m.bic };
        tried.push(row);
        onModel?.(row);
        if (Number.isFinite(m.aicc) && (!best || m.aicc < best.model.aicc))
          best = { model: m, row };
      } catch {
        /* order not estimable on this series */
      }
    }
  }
  if (!best) throw new DataError("No ARIMA order could be fitted to this series");
  return {
    model: best.model,
    order: [best.row.p, best.row.d, best.row.q],
    tried: tried.sort((a, b) => a.aicc - b.aicc),
  };
}

// ---------------------------------------------------------------------------------------------
// Simple benchmark forecasters and backtesting
// ---------------------------------------------------------------------------------------------
export const FORECASTERS = {
  naive: (x, h) => Array(h).fill(x[x.length - 1]),
  seasonal_naive: (x, h, { period = 1 } = {}) =>
    Array.from({ length: h }, (_, i) => x[x.length - period + (i % period)]),
  drift: (x, h) => {
    const slope = (x[x.length - 1] - x[0]) / (x.length - 1);
    return Array.from({ length: h }, (_, i) => x[x.length - 1] + slope * (i + 1));
  },
  mean: (x, h) => Array(h).fill(mean(x)),
  moving_average: (x, h, { window = 5 } = {}) => Array(h).fill(mean(x.slice(-window))),
  holt_winters: (x, h, { period = 1 } = {}) =>
    new HoltWinters({ period, trend: "add", seasonal: period > 1 ? "add" : "none" })
      .fit(x)
      .point(h),
  arima: (x, h, { order = [1, 1, 1] } = {}) =>
    new ARIMA({ p: order[0], d: order[1], q: order[2] }).fit(x).forecast(h).mean,
  auto_arima: (x, h) => autoArima(x, { maxP: 2, maxQ: 1 }).model.forecast(h).mean,
};

// Rolling-origin evaluation: fit on an expanding window, forecast `horizon` steps, slide forward by `step`.
export function backtest(
  series,
  method,
  { initial = null, horizon = 12, step = null, period = 1, options = {}, onFold = null } = {},
) {
  const x = clean(series);
  const fn = typeof method === "function" ? method : FORECASTERS[method];
  if (!fn)
    throw new DataError(
      `Unknown forecaster "${method}". Choose one of: ${Object.keys(FORECASTERS).join(", ")}`,
    );
  const start = initial || Math.max(Math.floor(x.length * 0.5), 2 * Math.max(period, 2) + 2);
  const hop = step || Math.max(1, Math.floor(horizon / 2));
  const folds = [];
  const errors = [];
  const apes = [];
  const scale = mean(x.slice(period).map((v, i) => Math.abs(v - x[i])));
  for (let origin = start; origin + horizon <= x.length; origin += hop) {
    const train = x.slice(0, origin);
    const actual = x.slice(origin, origin + horizon);
    let pred;
    try {
      pred = fn(train, horizon, { period, ...options });
    } catch (err) {
      folds.push({ origin, error: err.message });
      continue;
    }
    const fe = actual.map((a, i) => a - pred[i]);
    errors.push(...fe);
    actual.forEach((a, i) =>
      apes.push((2 * Math.abs(a - pred[i])) / (Math.abs(a) + Math.abs(pred[i]) || 1)),
    );
    const fold = {
      origin,
      mae: mean(fe.map(Math.abs)),
      rmse: Math.sqrt(mean(fe.map((v) => v * v))),
    };
    folds.push(fold);
    onFold?.(fold);
  }
  if (!errors.length)
    throw new DataError("The series is too short for this backtest configuration");
  return {
    folds,
    mae: mean(errors.map(Math.abs)),
    rmse: Math.sqrt(mean(errors.map((v) => v * v))),
    smape: mean(apes),
    mase: scale ? mean(errors.map(Math.abs)) / scale : null,
    bias: mean(errors),
    nFolds: folds.filter((f) => !f.error).length,
  };
}

export function compareForecasters(
  series,
  { methods = ["naive", "seasonal_naive", "drift", "holt_winters", "arima"], ...opts } = {},
) {
  return methods
    .map((m) => {
      try {
        return { method: m, ...backtest(series, m, opts) };
      } catch (e) {
        return { method: m, error: e.message };
      }
    })
    .sort((a, b) => (a.rmse ?? Infinity) - (b.rmse ?? Infinity));
}

// ---------------------------------------------------------------------------------------------
// Anomalies and change points
// ---------------------------------------------------------------------------------------------
export function detectAnomalies(
  series,
  { period = 0, method = "residual", threshold = 3.5, span = 20, k = 0.5, h = 5 } = {},
) {
  const x = clean(series);
  const n = x.length;
  let resid;
  if (method === "residual") {
    if (period > 1 && n >= 2 * period) {
      const dc = decompose(x, period);
      resid = dc.residual.map((r) => (r === null ? 0 : r));
    } else {
      const win = Math.max(5, Math.floor(n / 20));
      resid = x.map((v, t) => v - median(x.slice(Math.max(0, t - win), t + win + 1)));
    }
    const sigma = 1.4826 * mad(resid) || std(resid) || 1;
    const med = median(resid);
    const scores = resid.map((r) => (r - med) / sigma);
    return {
      method,
      scores,
      anomalies: scores
        .map((s, i) => ({ index: i, score: s, value: x[i] }))
        .filter((a) => Math.abs(a.score) > threshold),
    };
  }
  if (method === "ewma") {
    const lambda = 2 / (span + 1);
    let z = mean(x.slice(0, Math.min(10, n)));
    const sigma = std(x) || 1;
    const scores = [];
    const anomalies = [];
    x.forEach((v, i) => {
      const limit =
        threshold *
        sigma *
        Math.sqrt((lambda / (2 - lambda)) * (1 - (1 - lambda) ** (2 * (i + 1))));
      z = lambda * v + (1 - lambda) * z;
      const s = (z - mean(x)) / (limit / threshold || 1);
      scores.push(s);
      if (Math.abs(z - mean(x)) > limit) anomalies.push({ index: i, score: s, value: v });
    });
    return { method, scores, anomalies };
  }
  if (method === "cusum") {
    const m = median(x);
    const sigma = 1.4826 * mad(x) || std(x) || 1;
    let hi = 0;
    let lo = 0;
    const scores = [];
    const anomalies = [];
    x.forEach((v, i) => {
      const zv = (v - m) / sigma;
      hi = Math.max(0, hi + zv - k);
      lo = Math.max(0, lo - zv - k);
      scores.push(hi - lo);
      if (hi > h || lo > h) {
        anomalies.push({ index: i, score: hi > h ? hi : -lo, value: v });
        hi = 0;
        lo = 0;
      }
    });
    return { method, scores, anomalies };
  }
  throw new DataError("method must be residual, ewma or cusum");
}

// Binary segmentation for shifts in the mean, with a BIC-style penalty on the cost reduction.
export function changePoints(series, { minSize = 8, maxChanges = 10, penaltyScale = 3 } = {}) {
  const x = clean(series);
  const n = x.length;
  const sigma2 = ((1.4826 * mad(difference(x, 1))) / Math.SQRT2) ** 2 || std(x) ** 2 || 1;
  const penalty = penaltyScale * sigma2 * Math.log(n);
  const cost = (a, b) => {
    const seg = x.slice(a, b);
    const m = mean(seg);
    return seg.reduce((s, v) => s + (v - m) ** 2, 0);
  };
  const found = [];
  const split = (a, b) => {
    if (found.length >= maxChanges || b - a < 2 * minSize) return;
    const base = cost(a, b);
    let best = null;
    for (let t = a + minSize; t <= b - minSize; t++) {
      const gain = base - cost(a, t) - cost(t, b);
      if (!best || gain > best.gain) best = { t, gain };
    }
    if (best && best.gain > penalty) {
      found.push(best.t);
      split(a, best.t);
      split(best.t, b);
    }
  };
  split(0, n);
  const cuts = found.sort((a, b) => a - b);
  const bounds = [0, ...cuts, n];
  return {
    changePoints: cuts,
    segments: bounds.slice(1).map((b, i) => ({
      start: bounds[i],
      end: b,
      mean: mean(x.slice(bounds[i], b)),
      std: std(x.slice(bounds[i], b)),
    })),
  };
}

export { tcdf, round };
