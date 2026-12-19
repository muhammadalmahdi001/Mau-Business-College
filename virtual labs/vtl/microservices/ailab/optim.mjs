// Optimisers for autograd parameters (SGD, Adam, AdamW, RMSprop, Adagrad, Lion), learning-rate schedules,
// gradient clipping, parameter EMA, and two general-purpose numerical optimisers (L-BFGS, Nelder-Mead).

export class Optimizer {
  constructor(params, { lr = 0.01 } = {}) {
    this.params = params;
    this.lr = lr;
    this.stepCount = 0;
    this.state = params.map((p) => ({ p }));
  }

  zeroGrad() {
    for (const p of this.params) p.grad = null;
  }
  setLr(lr) {
    this.lr = lr;
  }

  step() {
    this.stepCount++;
    this.params.forEach((p, i) => {
      if (p.grad) this.update(p, p.grad, this.state[i]);
    });
  }

  update() {
    throw new Error("update() not implemented");
  }
}

const slot = (st, key, size) => st[key] || (st[key] = new Float64Array(size));

export class SGD extends Optimizer {
  constructor(
    params,
    { lr = 0.01, momentum = 0, nesterov = false, weightDecay = 0, dampening = 0 } = {},
  ) {
    super(params, { lr });
    Object.assign(this, { momentum, nesterov, weightDecay, dampening });
  }

  update(p, g, st) {
    const n = p.size;
    const d = p.data;
    const buf = this.momentum ? slot(st, "v", n) : null;
    for (let i = 0; i < n; i++) {
      let gi = g[i] + this.weightDecay * d[i];
      if (buf) {
        buf[i] = this.stepCount === 1 ? gi : this.momentum * buf[i] + (1 - this.dampening) * gi;
        gi = this.nesterov ? gi + this.momentum * buf[i] : buf[i];
      }
      d[i] -= this.lr * gi;
    }
  }
}

export class Adam extends Optimizer {
  constructor(
    params,
    {
      lr = 0.001,
      betas = [0.9, 0.999],
      eps = 1e-8,
      weightDecay = 0,
      decoupled = false,
      amsgrad = false,
    } = {},
  ) {
    super(params, { lr });
    Object.assign(this, { betas, eps, weightDecay, decoupled, amsgrad });
  }

  update(p, g, st) {
    const n = p.size;
    const d = p.data;
    const m = slot(st, "m", n);
    const v = slot(st, "v", n);
    const vmax = this.amsgrad ? slot(st, "vmax", n) : null;
    const [b1, b2] = this.betas;
    const c1 = 1 - b1 ** this.stepCount;
    const c2 = 1 - b2 ** this.stepCount;
    for (let i = 0; i < n; i++) {
      let gi = g[i];
      if (this.weightDecay && !this.decoupled) gi += this.weightDecay * d[i];
      m[i] = b1 * m[i] + (1 - b1) * gi;
      v[i] = b2 * v[i] + (1 - b2) * gi * gi;
      let vh = v[i] / c2;
      if (vmax) {
        vmax[i] = Math.max(vmax[i], vh);
        vh = vmax[i];
      }
      if (this.weightDecay && this.decoupled) d[i] -= this.lr * this.weightDecay * d[i];
      d[i] -= (this.lr * (m[i] / c1)) / (Math.sqrt(vh) + this.eps);
    }
  }
}

export class AdamW extends Adam {
  constructor(params, opts = {}) {
    super(params, { weightDecay: 0.01, ...opts, decoupled: true });
  }
}

export class RMSprop extends Optimizer {
  constructor(params, { lr = 0.01, alpha = 0.99, eps = 1e-8, momentum = 0, weightDecay = 0 } = {}) {
    super(params, { lr });
    Object.assign(this, { alpha, eps, momentum, weightDecay });
  }

  update(p, g, st) {
    const n = p.size;
    const d = p.data;
    const sq = slot(st, "sq", n);
    const buf = this.momentum ? slot(st, "buf", n) : null;
    for (let i = 0; i < n; i++) {
      const gi = g[i] + this.weightDecay * d[i];
      sq[i] = this.alpha * sq[i] + (1 - this.alpha) * gi * gi;
      const step = gi / (Math.sqrt(sq[i]) + this.eps);
      if (buf) {
        buf[i] = this.momentum * buf[i] + step;
        d[i] -= this.lr * buf[i];
      } else d[i] -= this.lr * step;
    }
  }
}

export class Adagrad extends Optimizer {
  constructor(params, { lr = 0.05, eps = 1e-10, weightDecay = 0 } = {}) {
    super(params, { lr });
    Object.assign(this, { eps, weightDecay });
  }

  update(p, g, st) {
    const acc = slot(st, "acc", p.size);
    for (let i = 0; i < p.size; i++) {
      const gi = g[i] + this.weightDecay * p.data[i];
      acc[i] += gi * gi;
      p.data[i] -= (this.lr * gi) / (Math.sqrt(acc[i]) + this.eps);
    }
  }
}

// Lion: sign-based update with interpolated momentum (Chen et al., 2023).
export class Lion extends Optimizer {
  constructor(params, { lr = 0.0003, betas = [0.9, 0.99], weightDecay = 0 } = {}) {
    super(params, { lr });
    Object.assign(this, { betas, weightDecay });
  }

  update(p, g, st) {
    const m = slot(st, "m", p.size);
    const [b1, b2] = this.betas;
    for (let i = 0; i < p.size; i++) {
      const c = b1 * m[i] + (1 - b1) * g[i];
      p.data[i] -= this.lr * (Math.sign(c) + this.weightDecay * p.data[i]);
      m[i] = b2 * m[i] + (1 - b2) * g[i];
    }
  }
}

export const OPTIMIZERS = {
  sgd: SGD,
  adam: Adam,
  adamw: AdamW,
  rmsprop: RMSprop,
  adagrad: Adagrad,
  lion: Lion,
};

export function makeOptimizer(name, params, opts = {}) {
  const C = OPTIMIZERS[String(name).toLowerCase()];
  if (!C)
    throw new Error(
      `Unknown optimizer "${name}". Choose one of: ${Object.keys(OPTIMIZERS).join(", ")}`,
    );
  return new C(params, opts);
}

// ---------------------------------------------------------------------------------------------
// Gradient utilities
// ---------------------------------------------------------------------------------------------
export function gradNorm(params) {
  let s = 0;
  for (const p of params)
    if (p.grad) for (let i = 0; i < p.grad.length; i++) s += p.grad[i] * p.grad[i];
  return Math.sqrt(s);
}

// Scale gradients so that their global L2 norm is at most maxNorm. Returns the norm before clipping.
export function clipGradNorm(params, maxNorm) {
  const norm = gradNorm(params);
  if (norm > maxNorm && norm > 0) {
    const k = maxNorm / (norm + 1e-12);
    for (const p of params) if (p.grad) for (let i = 0; i < p.grad.length; i++) p.grad[i] *= k;
  }
  return norm;
}

export function clipGradValue(params, limit) {
  for (const p of params)
    if (p.grad)
      for (let i = 0; i < p.grad.length; i++)
        p.grad[i] = Math.max(-limit, Math.min(limit, p.grad[i]));
}

export function hasNonFinite(params) {
  for (const p of params)
    for (let i = 0; i < p.size; i++) if (!Number.isFinite(p.data[i])) return true;
  return false;
}

// Exponential moving average of parameters (evaluation often improves with the averaged weights).
export class EMA {
  constructor(params, decay = 0.999) {
    this.params = params;
    this.decay = decay;
    this.shadow = params.map((p) => Float64Array.from(p.data));
    this.backup = null;
  }

  update() {
    this.params.forEach((p, k) => {
      const s = this.shadow[k];
      for (let i = 0; i < s.length; i++) s[i] = this.decay * s[i] + (1 - this.decay) * p.data[i];
    });
  }

  applyShadow() {
    this.backup = this.params.map((p) => Float64Array.from(p.data));
    this.params.forEach((p, k) => p.data.set(this.shadow[k]));
  }

  restore() {
    if (!this.backup) return;
    this.params.forEach((p, k) => p.data.set(this.backup[k]));
    this.backup = null;
  }
}

// ---------------------------------------------------------------------------------------------
// Learning-rate schedules: schedule(step) -> learning rate, step counted from 0.
// ---------------------------------------------------------------------------------------------
export function makeSchedule({
  type = "constant",
  baseLr = 0.01,
  totalSteps = 1000,
  warmupSteps = 0,
  minLrRatio = 0.01,
  stepSize = 100,
  gamma = 0.5,
  power = 1,
  maxLrRatio = 10,
} = {}) {
  const minLr = baseLr * minLrRatio;
  const warm = (s) =>
    warmupSteps > 0 && s < warmupSteps ? baseLr * ((s + 1) / warmupSteps) : null;
  const progress = (s) =>
    Math.min(1, Math.max(0, (s - warmupSteps) / Math.max(1, totalSteps - warmupSteps)));
  switch (type) {
    case "constant":
      return (s) => warm(s) ?? baseLr;
    case "step":
      return (s) => warm(s) ?? baseLr * gamma ** Math.floor(s / stepSize);
    case "exponential":
      return (s) => warm(s) ?? Math.max(minLr, baseLr * gamma ** (s / stepSize));
    case "cosine":
      return (s) =>
        warm(s) ?? minLr + 0.5 * (baseLr - minLr) * (1 + Math.cos(Math.PI * progress(s)));
    case "linear":
      return (s) => warm(s) ?? baseLr + (minLr - baseLr) * progress(s);
    case "polynomial":
      return (s) => warm(s) ?? minLr + (baseLr - minLr) * (1 - progress(s)) ** power;
    case "onecycle": {
      const peak = baseLr * maxLrRatio;
      const up = Math.max(1, Math.floor(totalSteps * 0.3));
      return (s) =>
        s < up
          ? baseLr + ((peak - baseLr) * s) / up
          : minLr +
            0.5 *
              (peak - minLr) *
              (1 + Math.cos((Math.PI * (s - up)) / Math.max(1, totalSteps - up)));
    }
    case "cyclic": {
      const peak = baseLr * maxLrRatio;
      const half = Math.max(1, stepSize);
      return (s) => {
        const cycle = Math.floor(1 + s / (2 * half));
        const x = Math.abs(s / half - 2 * cycle + 1);
        return baseLr + (peak - baseLr) * Math.max(0, 1 - x);
      };
    }
    default:
      throw new Error(
        `Unknown schedule "${type}". Choose one of: constant, step, exponential, cosine, linear, polynomial, onecycle, cyclic`,
      );
  }
}

export const SCHEDULE_TYPES = [
  "constant",
  "step",
  "exponential",
  "cosine",
  "linear",
  "polynomial",
  "onecycle",
  "cyclic",
];

// Reduce the learning rate when a monitored value stops improving.
export class ReduceOnPlateau {
  constructor({
    factor = 0.5,
    patience = 5,
    minLr = 1e-6,
    mode = "min",
    threshold = 1e-4,
    cooldown = 0,
  } = {}) {
    Object.assign(this, { factor, patience, minLr, mode, threshold, cooldown });
    this.best = mode === "min" ? Infinity : -Infinity;
    this.bad = 0;
    this.cool = 0;
  }

  improved(v) {
    return this.mode === "min"
      ? v < this.best * (1 - this.threshold)
      : v > this.best * (1 + this.threshold);
  }

  // Returns the (possibly reduced) learning rate.
  step(value, lr) {
    if (this.improved(value)) {
      this.best = value;
      this.bad = 0;
    } else if (this.cool > 0) this.cool--;
    else this.bad++;
    if (this.bad > this.patience) {
      this.bad = 0;
      this.cool = this.cooldown;
      return Math.max(this.minLr, lr * this.factor);
    }
    return lr;
  }
}

// ---------------------------------------------------------------------------------------------
// L-BFGS for smooth objectives: fn(x) -> { f, g }.
// ---------------------------------------------------------------------------------------------
export function lbfgs(
  fn,
  x0,
  { maxIter = 200, memory = 10, gtol = 1e-6, ftol = 1e-12, maxLineSearch = 30, onIter = null } = {},
) {
  const n = x0.length;
  let x = Float64Array.from(x0);
  let { f, g } = fn(x);
  const S = [];
  const Y = [];
  const RHO = [];
  let iter = 0;
  let converged = false;
  let evals = 1;
  const dotp = (a, b) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += a[i] * b[i];
    return s;
  };
  for (; iter < maxIter; iter++) {
    let gmax = 0;
    for (let i = 0; i < n; i++) gmax = Math.max(gmax, Math.abs(g[i]));
    if (gmax < gtol) {
      converged = true;
      break;
    }
    // Two-loop recursion for the search direction.
    const q = Float64Array.from(g);
    const alpha = new Array(S.length);
    for (let i = S.length - 1; i >= 0; i--) {
      alpha[i] = RHO[i] * dotp(S[i], q);
      for (let j = 0; j < n; j++) q[j] -= alpha[i] * Y[i][j];
    }
    if (S.length) {
      const k = S.length - 1;
      const gamma = dotp(S[k], Y[k]) / dotp(Y[k], Y[k]);
      for (let j = 0; j < n; j++) q[j] *= gamma;
    } else {
      const sc = 1 / Math.max(1, Math.sqrt(dotp(g, g)));
      for (let j = 0; j < n; j++) q[j] *= sc;
    }
    for (let i = 0; i < S.length; i++) {
      const beta = RHO[i] * dotp(Y[i], q);
      for (let j = 0; j < n; j++) q[j] += S[i][j] * (alpha[i] - beta);
    }
    const dir = q.map((v) => -v);
    let slope = dotp(g, dir);
    if (slope >= 0) {
      for (let j = 0; j < n; j++) dir[j] = -g[j];
      slope = -dotp(g, g);
      S.length = 0;
      Y.length = 0;
      RHO.length = 0;
    }
    // Backtracking line search with the Armijo condition.
    let step = 1;
    let xn;
    let fn2;
    let accepted = false;
    for (let ls = 0; ls < maxLineSearch; ls++) {
      xn = new Float64Array(n);
      for (let j = 0; j < n; j++) xn[j] = x[j] + step * dir[j];
      fn2 = fn(xn);
      evals++;
      if (Number.isFinite(fn2.f) && fn2.f <= f + 1e-4 * step * slope) {
        accepted = true;
        break;
      }
      step *= 0.5;
    }
    if (!accepted) break;
    const s = new Float64Array(n);
    const y = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      s[j] = xn[j] - x[j];
      y[j] = fn2.g[j] - g[j];
    }
    const sy = dotp(s, y);
    if (sy > 1e-12) {
      S.push(s);
      Y.push(y);
      RHO.push(1 / sy);
      if (S.length > memory) {
        S.shift();
        Y.shift();
        RHO.shift();
      }
    }
    const df = Math.abs(f - fn2.f);
    x = xn;
    f = fn2.f;
    g = fn2.g;
    if (onIter) onIter({ iter: iter + 1, f });
    if (df < ftol * Math.max(1, Math.abs(f))) {
      converged = true;
      iter++;
      break;
    }
  }
  return { x, f, iterations: iter, converged, evaluations: evals };
}

// ---------------------------------------------------------------------------------------------
// Derivative-free minimisation (Nelder-Mead simplex) with optional box bounds.
// ---------------------------------------------------------------------------------------------
export function nelderMead(
  fn,
  x0,
  { step = 0.1, maxIter = 400, tol = 1e-9, lo = null, hi = null } = {},
) {
  const n = x0.length;
  const clampX = (x) =>
    x.map((v, i) => Math.min(hi ? hi[i] : Infinity, Math.max(lo ? lo[i] : -Infinity, v)));
  let simplex = [clampX(Array.from(x0))];
  for (let i = 0; i < n; i++) {
    const p = Array.from(x0);
    p[i] += Array.isArray(step) ? step[i] : step * (Math.abs(p[i]) > 1e-8 ? Math.abs(p[i]) : 1);
    simplex.push(clampX(p));
  }
  let values = simplex.map(fn);
  let iter = 0;
  for (; iter < maxIter; iter++) {
    const order = values.map((_, i) => i).sort((a, b) => values[a] - values[b]);
    simplex = order.map((i) => simplex[i]);
    values = order.map((i) => values[i]);
    if (Math.abs(values[n] - values[0]) < tol * (Math.abs(values[0]) + tol)) break;
    const centroid = Array.from(
      { length: n },
      (_, j) => simplex.slice(0, n).reduce((s, p) => s + p[j], 0) / n,
    );
    const along = (t) => clampX(centroid.map((c, j) => c + t * (simplex[n][j] - c)));
    const xr = along(-1);
    const fr = fn(xr);
    if (fr < values[0]) {
      const xe = along(-2);
      const fe = fn(xe);
      if (fe < fr) {
        simplex[n] = xe;
        values[n] = fe;
      } else {
        simplex[n] = xr;
        values[n] = fr;
      }
    } else if (fr < values[n - 1]) {
      simplex[n] = xr;
      values[n] = fr;
    } else {
      const xc = fr < values[n] ? along(-0.5) : along(0.5);
      const fc = fn(xc);
      if (fc < Math.min(fr, values[n])) {
        simplex[n] = xc;
        values[n] = fc;
      } else {
        for (let i = 1; i <= n; i++) {
          simplex[i] = clampX(simplex[i].map((v, j) => simplex[0][j] + 0.5 * (v - simplex[0][j])));
          values[i] = fn(simplex[i]);
        }
      }
    }
  }
  const best = values.indexOf(Math.min(...values));
  return { x: simplex[best], f: values[best], iterations: iter };
}

// Golden-section minimisation of a unimodal function on [a, b].
export function goldenSection(f, a, b, tol = 1e-6, maxIter = 200) {
  const phi = (Math.sqrt(5) - 1) / 2;
  let c = b - phi * (b - a);
  let d = a + phi * (b - a);
  let fc = f(c);
  let fd = f(d);
  for (let i = 0; i < maxIter && Math.abs(b - a) > tol; i++) {
    if (fc < fd) {
      b = d;
      d = c;
      fd = fc;
      c = b - phi * (b - a);
      fc = f(c);
    } else {
      a = c;
      c = d;
      fc = fd;
      d = a + phi * (b - a);
      fd = f(d);
    }
  }
  const x = (a + b) / 2;
  return { x, f: f(x) };
}
