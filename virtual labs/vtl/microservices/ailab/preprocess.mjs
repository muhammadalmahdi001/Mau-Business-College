// Feature engineering. Matrix transformers (scalers, power transform, polynomial features, selectors) and the
// "design plan": a JSON-serialisable recipe learned from a Frame that turns raw records (what a client sends to
// a served model) into the numeric matrix an estimator expects, with training baselines for drift monitoring.
import { mean, std, median, quantile, quantileSorted, minMax, round } from "./linalg.mjs";
import { goldenSection } from "./optim.mjs";
import { DataError, isMissingToken } from "./dataset.mjs";
import { mutualInformation, discretize } from "./dataset.mjs";
import { fcdf } from "./special.mjs";

// ---------------------------------------------------------------------------------------------
// Matrix-level transformers
// ---------------------------------------------------------------------------------------------
export class StandardScaler {
  fit(X) {
    const d = X[0].length;
    this.mean = new Float64Array(d);
    this.scale = new Float64Array(d);
    for (let j = 0; j < d; j++) {
      let s = 0;
      for (const r of X) s += r[j];
      this.mean[j] = s / X.length;
      let v = 0;
      for (const r of X) v += (r[j] - this.mean[j]) ** 2;
      this.scale[j] = Math.sqrt(v / X.length) || 1;
    }
    return this;
  }

  transform(X) {
    return X.map((r) => Float64Array.from(r, (v, j) => (v - this.mean[j]) / this.scale[j]));
  }
  inverse(X) {
    return X.map((r) => Float64Array.from(r, (v, j) => v * this.scale[j] + this.mean[j]));
  }
  fitTransform(X) {
    return this.fit(X).transform(X);
  }
  toJSON() {
    return { type: "standard", mean: Array.from(this.mean), scale: Array.from(this.scale) };
  }
  static fromJSON(j) {
    const s = new StandardScaler();
    s.mean = Float64Array.from(j.mean);
    s.scale = Float64Array.from(j.scale);
    return s;
  }
}

export class MinMaxScaler {
  constructor(lo = 0, hi = 1) {
    this.lo = lo;
    this.hi = hi;
  }

  fit(X) {
    const d = X[0].length;
    this.min = new Float64Array(d).fill(Infinity);
    this.max = new Float64Array(d).fill(-Infinity);
    for (const r of X)
      for (let j = 0; j < d; j++) {
        if (r[j] < this.min[j]) this.min[j] = r[j];
        if (r[j] > this.max[j]) this.max[j] = r[j];
      }
    return this;
  }

  transform(X) {
    return X.map((r) =>
      Float64Array.from(r, (v, j) => {
        const range = this.max[j] - this.min[j] || 1;
        return this.lo + ((v - this.min[j]) / range) * (this.hi - this.lo);
      }),
    );
  }

  fitTransform(X) {
    return this.fit(X).transform(X);
  }
  toJSON() {
    return {
      type: "minmax",
      lo: this.lo,
      hi: this.hi,
      min: Array.from(this.min),
      max: Array.from(this.max),
    };
  }
  static fromJSON(j) {
    const s = new MinMaxScaler(j.lo, j.hi);
    s.min = Float64Array.from(j.min);
    s.max = Float64Array.from(j.max);
    return s;
  }
}

// Median / IQR scaling: insensitive to outliers.
export class RobustScaler {
  fit(X) {
    const d = X[0].length;
    this.center = new Float64Array(d);
    this.scale = new Float64Array(d);
    for (let j = 0; j < d; j++) {
      const col = Float64Array.from(X, (r) => r[j]).sort();
      this.center[j] = quantileSorted(col, 0.5);
      this.scale[j] = quantileSorted(col, 0.75) - quantileSorted(col, 0.25) || 1;
    }
    return this;
  }

  transform(X) {
    return X.map((r) => Float64Array.from(r, (v, j) => (v - this.center[j]) / this.scale[j]));
  }
  fitTransform(X) {
    return this.fit(X).transform(X);
  }
  toJSON() {
    return { type: "robust", center: Array.from(this.center), scale: Array.from(this.scale) };
  }
  static fromJSON(j) {
    const s = new RobustScaler();
    s.center = Float64Array.from(j.center);
    s.scale = Float64Array.from(j.scale);
    return s;
  }
}

export function makeScaler(kind) {
  if (kind === "standard") return new StandardScaler();
  if (kind === "minmax") return new MinMaxScaler();
  if (kind === "robust") return new RobustScaler();
  throw new DataError(`Unknown scaler "${kind}". Choose standard, minmax, robust or none.`);
}

export function scalerFromJSON(j) {
  if (!j) return null;
  if (j.type === "standard") return StandardScaler.fromJSON(j);
  if (j.type === "minmax") return MinMaxScaler.fromJSON(j);
  if (j.type === "robust") return RobustScaler.fromJSON(j);
  throw new DataError(`Unknown scaler type ${j.type}`);
}

// Yeo-Johnson power transform for one column, with lambda chosen by maximum likelihood.
export function yeoJohnson(x, lambda) {
  if (x >= 0) return Math.abs(lambda) < 1e-9 ? Math.log1p(x) : ((x + 1) ** lambda - 1) / lambda;
  return Math.abs(lambda - 2) < 1e-9
    ? -Math.log1p(-x)
    : -(((1 - x) ** (2 - lambda) - 1) / (2 - lambda));
}

export function fitYeoJohnson(values) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 5) return 1;
  const n = v.length;
  const nll = (lam) => {
    const t = v.map((x) => yeoJohnson(x, lam));
    const m = mean(t);
    let ss = 0;
    for (const a of t) ss += (a - m) ** 2;
    const variance = ss / n || 1e-12;
    let jac = 0;
    for (const x of v) jac += Math.sign(x) * Math.log1p(Math.abs(x));
    return (n / 2) * Math.log(variance) - (lam - 1) * jac;
  };
  return goldenSection(nll, -3, 4, 1e-4).x;
}

// Degree-2/3 polynomial and interaction features (bias column excluded).
export class PolynomialFeatures {
  constructor(degree = 2, interactionOnly = false) {
    this.degree = degree;
    this.interactionOnly = interactionOnly;
  }

  combos(d) {
    const out = [];
    const rec = (start, chosen) => {
      if (chosen.length >= 1) out.push(chosen.slice());
      if (chosen.length === this.degree) return;
      for (let j = start; j < d; j++) {
        if (this.interactionOnly && chosen.includes(j)) continue;
        chosen.push(j);
        rec(this.interactionOnly ? j + 1 : j, chosen);
        chosen.pop();
      }
    };
    rec(0, []);
    return out.sort((a, b) => a.length - b.length);
  }

  fit(X, names = null) {
    this.d = X[0].length;
    this.terms = this.combos(this.d);
    this.names = this.terms.map((t) => t.map((j) => names?.[j] || `x${j}`).join("*"));
    return this;
  }

  transform(X) {
    return X.map((r) => Float64Array.from(this.terms, (t) => t.reduce((p, j) => p * r[j], 1)));
  }
}

export function selectKBest(X, y, k, { task = "classification", names = null } = {}) {
  const d = X[0].length;
  const scores = new Float64Array(d);
  const tDisc =
    task === "classification"
      ? Array.from(y, String)
      : discretize({ type: "numeric", values: Array.from(y) }, 8);
  for (let j = 0; j < d; j++)
    scores[j] = mutualInformation(
      discretize({ type: "numeric", values: X.map((r) => r[j]) }, 8),
      tDisc,
    );
  const order = Array.from({ length: d }, (_, j) => j).sort((a, b) => scores[b] - scores[a]);
  const keep = order.slice(0, Math.min(k, d)).sort((a, b) => a - b);
  return { keep, scores: Array.from(scores), names: names ? keep.map((j) => names[j]) : null };
}

// One-way ANOVA F test of each feature against class labels.
export function anovaF(X, labels) {
  const d = X[0].length;
  const groups = new Map();
  labels.forEach((l, i) => {
    if (!groups.has(l)) groups.set(l, []);
    groups.get(l).push(i);
  });
  const k = groups.size;
  const n = X.length;
  return Array.from({ length: d }, (_, j) => {
    const all = mean(X.map((r) => r[j]));
    let between = 0;
    let within = 0;
    for (const idx of groups.values()) {
      const m = mean(idx.map((i) => X[i][j]));
      between += idx.length * (m - all) ** 2;
      for (const i of idx) within += (X[i][j] - m) ** 2;
    }
    const F = k > 1 && n > k && within > 0 ? between / (k - 1) / (within / (n - k)) : 0;
    return { feature: j, F, p: k > 1 && n > k ? 1 - fcdf(F, k - 1, n - k) : 1 };
  });
}

export function dropLowVariance(X, threshold = 1e-12) {
  const d = X[0].length;
  const keep = [];
  for (let j = 0; j < d; j++) {
    const col = X.map((r) => r[j]);
    if (std(col, 0) ** 2 > threshold) keep.push(j);
  }
  return keep;
}

// Remove one feature from every pair whose absolute Pearson correlation exceeds the threshold.
export function dropCorrelated(X, threshold = 0.95) {
  const d = X[0].length;
  const cols = Array.from({ length: d }, (_, j) => X.map((r) => r[j]));
  const dropped = new Set();
  for (let i = 0; i < d; i++) {
    if (dropped.has(i)) continue;
    for (let j = i + 1; j < d; j++) {
      if (dropped.has(j)) continue;
      const mi = mean(cols[i]);
      const mj = mean(cols[j]);
      let sxy = 0;
      let sxx = 0;
      let syy = 0;
      for (let r = 0; r < X.length; r++) {
        const a = cols[i][r] - mi;
        const b = cols[j][r] - mj;
        sxy += a * b;
        sxx += a * a;
        syy += b * b;
      }
      if (sxx > 0 && syy > 0 && Math.abs(sxy / Math.sqrt(sxx * syy)) > threshold) dropped.add(j);
    }
  }
  return Array.from({ length: d }, (_, j) => j).filter((j) => !dropped.has(j));
}

// ---------------------------------------------------------------------------------------------
// Design plan: raw records -> numeric matrix
// ---------------------------------------------------------------------------------------------
const HASH_DIM = 32;
const fnv = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
};

function hashText(text, dim = HASH_DIM) {
  const out = new Float64Array(dim);
  const tokens =
    String(text || "")
      .toLowerCase()
      .match(/[a-z0-9']+/g) || [];
  for (const t of tokens) {
    const h = fnv(t);
    out[h % dim] += h & 0x80000000 ? -1 : 1;
  }
  const norm = Math.sqrt(out.reduce((s, v) => s + v * v, 0)) || 1;
  return out.map((v) => v / norm);
}

const TWO_PI = 2 * Math.PI;

function coerceNumber(v) {
  if (isMissingToken(v)) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const n = Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
}

function coerceCategory(v) {
  return isMissingToken(v) ? null : String(v).trim();
}

function coerceBoolean(v) {
  if (isMissingToken(v)) return null;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "number") return v ? 1 : 0;
  const s = String(v).trim().toLowerCase();
  if (["true", "yes", "y", "t", "1"].includes(s)) return 1;
  if (["false", "no", "n", "f", "0"].includes(s)) return 0;
  return null;
}

function coerceDate(v) {
  if (isMissingToken(v)) return null;
  const t = typeof v === "number" ? v : Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
}

export function sortClasses(values) {
  const uniq = [...new Set(values)];
  const allNumeric = uniq.every((v) => v !== "" && Number.isFinite(Number(v)));
  return uniq.sort((a, b) =>
    allNumeric ? Number(a) - Number(b) : String(a).localeCompare(String(b)),
  );
}

// spec: { target, task, features, exclude, numeric:{impute,scale,power,clip}, categorical:{encode,maxCategories,minFrequency},
//         missingIndicators, polynomial:{degree,interactionOnly,maxBase}, text:{dim} }
export function fitPlan(frame, spec = {}) {
  const target = spec.target || null;
  const exclude = new Set([...(spec.exclude || []), ...(target ? [target] : [])]);
  let task = spec.task || "auto";
  let classes = null;
  let y = null;
  let rowIndex = Array.from({ length: frame.nrows }, (_, i) => i);
  if (target) {
    const tcol = frame.col(target);
    if (task === "auto")
      task =
        tcol.type === "numeric" && new Set(tcol.values.filter((v) => v !== null)).size > 12
          ? "regression"
          : "classification";
    rowIndex = rowIndex.filter((i) => tcol.values[i] !== null);
    if (!rowIndex.length) throw new DataError(`Every value of the target "${target}" is missing`);
    if (task === "classification") {
      const labels = rowIndex.map((i) => String(tcol.values[i]));
      classes = sortClasses(labels);
      if (classes.length < 2)
        throw new DataError(
          `The target "${target}" has a single class; there is nothing to learn.`,
        );
      if (classes.length > 60)
        throw new DataError(
          `The target "${target}" has ${classes.length} distinct values; that looks like a regression target.`,
        );
      const pos = new Map(classes.map((c, k) => [c, k]));
      y = Int32Array.from(labels, (l) => pos.get(l));
    } else {
      if (tcol.type !== "numeric" && tcol.type !== "boolean")
        throw new DataError(`Regression needs a numeric target; "${target}" is ${tcol.type}.`);
      y = Float64Array.from(rowIndex, (i) => tcol.values[i]);
    }
  }
  const featureNames = (spec.features && spec.features.length ? spec.features : frame.names).filter(
    (n) => !exclude.has(n),
  );
  if (!featureNames.length) throw new DataError("No feature columns left after exclusions");
  const num = {
    impute: "median",
    scale: "standard",
    power: false,
    clip: false,
    ...(spec.numeric || {}),
  };
  const cat = { encode: "onehot", maxCategories: 20, minFrequency: 0, ...(spec.categorical || {}) };
  const indicators = spec.missingIndicators !== false;
  const textDim = spec.text?.dim || HASH_DIM;
  const encodeByTarget =
    cat.encode === "target" && y && (task === "regression" || classes.length === 2);

  const colPlans = [];
  const baseline = { numeric: {}, categorical: {}, rows: rowIndex.length };
  for (const name of featureNames) {
    const col = frame.col(name);
    const vals = rowIndex.map((i) => col.values[i]);
    const miss = vals.filter((v) => v === null).length;
    const missingRate = miss / (vals.length || 1);
    if (miss === vals.length) continue;
    if (col.type === "numeric") {
      const present = vals.filter((v) => v !== null);
      const sorted = Float64Array.from(present).sort();
      const fillValue =
        num.impute === "mean" ? mean(present) : num.impute === "zero" ? 0 : median(present);
      const q = (p) => quantileSorted(sorted, p);
      const clip = num.clip ? [q(0.01), q(0.99)] : null;
      let lambda = null;
      if (num.power) lambda = fitYeoJohnson(present);
      const withFill = vals.map((v) => {
        let x = v === null ? fillValue : v;
        if (clip) x = Math.min(clip[1], Math.max(clip[0], x));
        if (lambda !== null) x = yeoJohnson(x, lambda);
        return x;
      });
      let center = 0;
      let scale = 1;
      if (num.scale === "standard") {
        center = mean(withFill);
        scale = std(withFill, 0) || 1;
      } else if (num.scale === "minmax") {
        const [lo, hi] = minMax(withFill);
        center = lo;
        scale = hi - lo || 1;
      } else if (num.scale === "robust") {
        const s = Float64Array.from(withFill).sort();
        center = quantileSorted(s, 0.5);
        scale = quantileSorted(s, 0.75) - quantileSorted(s, 0.25) || 1;
      }
      colPlans.push({
        name,
        kind: "numeric",
        fillValue,
        center,
        scale,
        clip,
        lambda,
        indicator: indicators && miss > 0,
      });
      baseline.numeric[name] = {
        mean: mean(present),
        std: std(present),
        min: sorted[0],
        max: sorted[sorted.length - 1],
        missingRate,
        edges: Array.from({ length: 9 }, (_, k) => q((k + 1) / 10)),
      };
    } else if (col.type === "boolean") {
      const present = vals.filter((v) => v !== null);
      colPlans.push({
        name,
        kind: "boolean",
        fillValue: mean(present) >= 0.5 ? 1 : 0,
        indicator: indicators && miss > 0,
      });
      baseline.categorical[name] = {
        freq: { 1: mean(present), 0: 1 - mean(present) },
        missingRate,
      };
    } else if (col.type === "datetime") {
      const present = vals.filter((v) => v !== null);
      const origin = Math.min(...present);
      const span = Math.max(...present) - origin || 1;
      colPlans.push({
        name,
        kind: "datetime",
        origin,
        span,
        fillValue: median(present),
        indicator: indicators && miss > 0,
      });
      baseline.numeric[name] = {
        mean: mean(present),
        std: std(present),
        min: origin,
        max: origin + span,
        missingRate,
        edges: Array.from({ length: 9 }, (_, k) => quantile(present, (k + 1) / 10)),
      };
    } else if (col.type === "text") {
      colPlans.push({ name, kind: "text", dim: textDim });
    } else {
      const counts = new Map();
      for (const v of vals) if (v !== null) counts.set(v, (counts.get(v) || 0) + 1);
      const total = vals.length - miss;
      let cats = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .filter(([, c]) => c / total >= cat.minFrequency)
        .slice(0, cat.maxCategories)
        .map(([v]) => v);
      const hasOther = counts.size > cats.length;
      baseline.categorical[name] = {
        freq: Object.fromEntries([...counts.entries()].map(([k, c]) => [k, c / total])),
        missingRate,
      };
      if (encodeByTarget) {
        const prior =
          task === "regression"
            ? mean(Array.from(y))
            : mean(Array.from(y, (v) => (v === 1 ? 1 : 0)));
        const smoothing = cat.smoothing ?? 10;
        const sums = new Map();
        rowIndex.forEach((i, r) => {
          const v = col.values[i];
          if (v === null) return;
          const t = task === "regression" ? y[r] : y[r] === 1 ? 1 : 0;
          const s = sums.get(v) || { n: 0, t: 0 };
          s.n++;
          s.t += t;
          sums.set(v, s);
        });
        const table = {};
        for (const [v, s] of sums) table[v] = (s.t + smoothing * prior) / (s.n + smoothing);
        colPlans.push({ name, kind: "target", table, prior, indicator: indicators && miss > 0 });
      } else if (cat.encode === "ordinal") {
        colPlans.push({
          name,
          kind: "ordinal",
          categories: cats,
          indicator: indicators && miss > 0,
        });
      } else {
        colPlans.push({
          name,
          kind: "onehot",
          categories: cats,
          other: hasOther,
          missingBucket: miss > 0,
        });
      }
    }
  }
  if (!colPlans.length) throw new DataError("None of the selected columns contain usable values");

  const plan = {
    version: 1,
    task,
    target,
    classes,
    columns: colPlans,
    polynomial: null,
    baseline,
    featureNames: [],
    inputSchema: {},
  };
  for (const c of colPlans) plan.inputSchema[c.name] = frame.col(c.name).type;
  plan.featureNames = planFeatureNames(plan);
  let X = applyPlanToFrame(plan, frame, rowIndex);
  if (spec.polynomial && spec.polynomial.degree >= 2) {
    const maxBase = spec.polynomial.maxBase || 12;
    const baseIdx = plan.featureNames
      .map((n, j) => ({ n, j }))
      .filter(({ n }) => !n.includes("=") && !n.endsWith("__missing"))
      .slice(0, maxBase)
      .map(({ j }) => j);
    const pf = new PolynomialFeatures(
      spec.polynomial.degree,
      !!spec.polynomial.interactionOnly,
    ).fit(
      X.map((r) => baseIdx.map((j) => r[j])),
      baseIdx.map((j) => plan.featureNames[j]),
    );
    plan.polynomial = {
      degree: spec.polynomial.degree,
      interactionOnly: !!spec.polynomial.interactionOnly,
      baseIdx,
    };
    plan.featureNames = [
      ...plan.featureNames,
      ...pf.names.filter((_, k) => pf.terms[k].length > 1),
    ];
    X = applyPolynomial(plan, X);
  }
  return { plan, X, y, rowIndex, featureNames: plan.featureNames, classes, task };
}

function planFeatureNames(plan) {
  const names = [];
  for (const c of plan.columns) {
    if (c.kind === "numeric" || c.kind === "boolean" || c.kind === "ordinal" || c.kind === "target")
      names.push(c.name);
    else if (c.kind === "datetime")
      names.push(
        `${c.name}__t`,
        `${c.name}__month_sin`,
        `${c.name}__month_cos`,
        `${c.name}__dow_sin`,
        `${c.name}__dow_cos`,
      );
    else if (c.kind === "text") for (let k = 0; k < c.dim; k++) names.push(`${c.name}__h${k}`);
    else if (c.kind === "onehot") {
      for (const v of c.categories) names.push(`${c.name}=${v}`);
      if (c.other) names.push(`${c.name}=__other__`);
      if (c.missingBucket) names.push(`${c.name}=__missing__`);
    }
    if (c.indicator) names.push(`${c.name}__missing`);
  }
  return names;
}

function applyPolynomial(plan, X) {
  const { degree, interactionOnly, baseIdx } = plan.polynomial;
  const pf = new PolynomialFeatures(degree, interactionOnly);
  pf.d = baseIdx.length;
  pf.terms = pf.combos(baseIdx.length).filter((t) => t.length > 1);
  return X.map((r) => {
    const out = new Float64Array(r.length + pf.terms.length);
    out.set(r, 0);
    pf.terms.forEach((t, k) => {
      out[r.length + k] = t.reduce((p, j) => p * r[baseIdx[j]], 1);
    });
    return out;
  });
}

function encodeRow(plan, get, out) {
  let p = 0;
  for (const c of plan.columns) {
    const raw = get(c.name);
    if (c.kind === "numeric") {
      const v = coerceNumber(raw);
      let x = v === null ? c.fillValue : v;
      if (c.clip) x = Math.min(c.clip[1], Math.max(c.clip[0], x));
      if (c.lambda !== null) x = yeoJohnson(x, c.lambda);
      out[p++] = (x - c.center) / c.scale;
      if (c.indicator) out[p++] = v === null ? 1 : 0;
    } else if (c.kind === "boolean") {
      const v = coerceBoolean(raw);
      out[p++] = v === null ? c.fillValue : v;
      if (c.indicator) out[p++] = v === null ? 1 : 0;
    } else if (c.kind === "datetime") {
      const t = coerceDate(raw);
      const x = t === null ? c.fillValue : t;
      const d = new Date(x);
      out[p++] = (x - c.origin) / c.span;
      out[p++] = Math.sin((TWO_PI * d.getUTCMonth()) / 12);
      out[p++] = Math.cos((TWO_PI * d.getUTCMonth()) / 12);
      out[p++] = Math.sin((TWO_PI * d.getUTCDay()) / 7);
      out[p++] = Math.cos((TWO_PI * d.getUTCDay()) / 7);
      if (c.indicator) out[p++] = t === null ? 1 : 0;
    } else if (c.kind === "text") {
      const h = hashText(raw, c.dim);
      for (let k = 0; k < c.dim; k++) out[p++] = h[k];
    } else if (c.kind === "ordinal") {
      const v = coerceCategory(raw);
      const k = v === null ? -1 : c.categories.indexOf(v);
      out[p++] = k < 0 ? c.categories.length : k;
      if (c.indicator) out[p++] = v === null ? 1 : 0;
    } else if (c.kind === "target") {
      const v = coerceCategory(raw);
      out[p++] = v !== null && c.table[v] !== undefined ? c.table[v] : c.prior;
      if (c.indicator) out[p++] = v === null ? 1 : 0;
    } else if (c.kind === "onehot") {
      const v = coerceCategory(raw);
      const k = v === null ? -1 : c.categories.indexOf(v);
      for (let q = 0; q < c.categories.length; q++) out[p++] = q === k ? 1 : 0;
      if (c.other) out[p++] = v !== null && k < 0 ? 1 : 0;
      if (c.missingBucket) out[p++] = v === null ? 1 : 0;
    }
  }
  return p;
}

const baseWidth = (plan) =>
  plan.columns.reduce(
    (w, c) =>
      w +
      (c.kind === "datetime"
        ? 5
        : c.kind === "text"
          ? c.dim
          : c.kind === "onehot"
            ? c.categories.length + (c.other ? 1 : 0) + (c.missingBucket ? 1 : 0)
            : 1) +
      (c.indicator ? 1 : 0),
    0,
  );

export function applyPlanToFrame(plan, frame, rows = null) {
  const idx = rows || Array.from({ length: frame.nrows }, (_, i) => i);
  const width = baseWidth(plan);
  const cols = new Map(
    plan.columns.map((c) => [c.name, frame.has(c.name) ? frame.col(c.name).values : null]),
  );
  return idx.map((i) => {
    const out = new Float64Array(width);
    encodeRow(
      plan,
      (name) => {
        const v = cols.get(name);
        return v ? v[i] : null;
      },
      out,
    );
    return out;
  });
}

// Transform raw JSON records (as a client would send them) into the feature matrix.
export function transformRecords(plan, records) {
  const width = baseWidth(plan);
  let X = records.map((rec) => {
    const out = new Float64Array(width);
    encodeRow(plan, (name) => rec?.[name], out);
    return out;
  });
  if (plan.polynomial) X = applyPolynomial(plan, X);
  return X;
}

export function planWidth(plan) {
  return plan.featureNames.length;
}

// Check a record against what the model was trained on and report anything suspicious.
export function validateRecord(plan, record, { rangeSlack = 3 } = {}) {
  const issues = [];
  if (record === null || typeof record !== "object" || Array.isArray(record))
    return [{ level: "error", field: "*", message: "A record must be a JSON object" }];
  for (const c of plan.columns) {
    const raw = record[c.name];
    if (raw === undefined || isMissingToken(raw)) {
      issues.push({
        level: "warn",
        field: c.name,
        message: "missing value; the training default is used",
      });
      continue;
    }
    if (c.kind === "numeric") {
      const v = coerceNumber(raw);
      if (v === null) {
        issues.push({
          level: "error",
          field: c.name,
          message: `expected a number, got ${JSON.stringify(raw)}`,
        });
        continue;
      }
      const b = plan.baseline.numeric[c.name];
      if (b) {
        const span = b.max - b.min || Math.abs(b.max) || 1;
        if (v < b.min - rangeSlack * span || v > b.max + rangeSlack * span)
          issues.push({
            level: "warn",
            field: c.name,
            message: `value ${v} is far outside the training range [${round(b.min, 4)}, ${round(b.max, 4)}]`,
          });
      }
    } else if (c.kind === "boolean") {
      if (coerceBoolean(raw) === null)
        issues.push({
          level: "error",
          field: c.name,
          message: `expected true/false, got ${JSON.stringify(raw)}`,
        });
    } else if (c.kind === "datetime") {
      if (coerceDate(raw) === null)
        issues.push({
          level: "error",
          field: c.name,
          message: `expected an ISO date, got ${JSON.stringify(raw)}`,
        });
    } else if (c.kind === "onehot" || c.kind === "ordinal") {
      const v = coerceCategory(raw);
      if (v !== null && !c.categories.includes(v))
        issues.push({
          level: "warn",
          field: c.name,
          message: `unseen category "${v}"; it is treated as ${c.kind === "onehot" && c.other ? "other" : "unknown"}`,
        });
    }
  }
  const known = new Set(plan.columns.map((c) => c.name));
  for (const k of Object.keys(record))
    if (!known.has(k) && k !== plan.target)
      issues.push({ level: "info", field: k, message: "not used by this model" });
  return issues;
}

export function encodeLabels(plan, labels) {
  const pos = new Map(plan.classes.map((c, k) => [c, k]));
  return Int32Array.from(labels, (l) => {
    const k = pos.get(String(l));
    if (k === undefined)
      throw new DataError(`Unknown class "${l}"; the model knows: ${plan.classes.join(", ")}`);
    return k;
  });
}
