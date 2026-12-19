// Generators for learning datasets with a known ground truth: geometric classification problems,
// make_classification-style tabular data, Friedman regression benchmarks, a mixed-type credit scenario
// (with an optional, measurable bias for fairness exercises), time series with planted anomalies and
// change points, a templated sentiment corpus, and customer segments for clustering.
import { Rng } from "./rng.mjs";
import { Frame, DataError } from "./dataset.mjs";
import { sigmoid } from "./linalg.mjs";

const numCol = (name, values) => ({ name, type: "numeric", values });
const catCol = (name, values) => ({
  name,
  type: "categorical",
  values: values.map((v) => (v === null ? null : String(v))),
});

const clampInt = (v, lo, hi, name) => {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n) || n < lo || n > hi)
    throw new DataError(`${name} must be an integer between ${lo} and ${hi}`);
  return n;
};

function twoD(name, pts, labels) {
  return new Frame([
    numCol(
      "x1",
      pts.map((p) => p[0]),
    ),
    numCol(
      "x2",
      pts.map((p) => p[1]),
    ),
    catCol("label", labels),
  ]);
}

function blobs({ n = 300, classes = 3, spread = 1, separation = 4, seed }) {
  const rng = new Rng(`blobs:${seed}`);
  const centers = Array.from({ length: classes }, (_, k) => [
    separation * Math.cos((2 * Math.PI * k) / classes),
    separation * Math.sin((2 * Math.PI * k) / classes),
  ]);
  const pts = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const c = i % classes;
    pts.push([centers[c][0] + rng.norm() * spread, centers[c][1] + rng.norm() * spread]);
    labels.push(c);
  }
  return twoD("blobs", pts, labels);
}

function moons({ n = 300, noise = 0.15, seed }) {
  const rng = new Rng(`moons:${seed}`);
  const pts = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const c = i % 2;
    const t = Math.PI * rng.random();
    pts.push(
      c === 0
        ? [Math.cos(t) + rng.norm() * noise, Math.sin(t) + rng.norm() * noise]
        : [1 - Math.cos(t) + rng.norm() * noise, 0.5 - Math.sin(t) + rng.norm() * noise],
    );
    labels.push(c);
  }
  return twoD("moons", pts, labels);
}

function circles({ n = 300, noise = 0.08, factor = 0.5, seed }) {
  const rng = new Rng(`circles:${seed}`);
  const pts = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const c = i % 2;
    const t = 2 * Math.PI * rng.random();
    const r = c === 0 ? 1 : factor;
    pts.push([r * Math.cos(t) + rng.norm() * noise, r * Math.sin(t) + rng.norm() * noise]);
    labels.push(c);
  }
  return twoD("circles", pts, labels);
}

function spirals({ n = 400, classes = 2, noise = 0.15, turns = 2, seed }) {
  const rng = new Rng(`spirals:${seed}`);
  const pts = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const c = i % classes;
    const t = rng.random();
    const th = (2 * Math.PI * c) / classes + t * turns * 2 * Math.PI + rng.norm() * noise;
    pts.push([t * 5 * Math.cos(th), t * 5 * Math.sin(th)]);
    labels.push(c);
  }
  return twoD("spirals", pts, labels);
}

function xor({ n = 300, noise = 0.2, seed }) {
  const rng = new Rng(`xor:${seed}`);
  const pts = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const a = rng.bernoulli(0.5) ? 1 : 0;
    const b = rng.bernoulli(0.5) ? 1 : 0;
    pts.push([a + rng.norm() * noise, b + rng.norm() * noise]);
    labels.push(a ^ b);
  }
  return twoD("xor", pts, labels);
}

function checkerboard({ n = 600, cells = 4, noise = 0.02, seed }) {
  const rng = new Rng(`checker:${seed}`);
  const pts = [];
  const labels = [];
  for (let i = 0; i < n; i++) {
    const x = rng.random() * cells;
    const y = rng.random() * cells;
    pts.push([x + rng.norm() * noise, y + rng.norm() * noise]);
    labels.push((Math.floor(x) + Math.floor(y)) % 2);
  }
  return twoD("checkerboard", pts, labels);
}

// Tabular classification with informative, redundant (linear combinations) and pure-noise features.
function classification({
  n = 500,
  features = 12,
  informative = 4,
  redundant = 3,
  classes = 2,
  classSep = 1.5,
  flip = 0.02,
  imbalance = 0,
  seed,
}) {
  const rng = new Rng(`cls:${seed}`);
  if (informative + redundant > features)
    throw new DataError("informative + redundant must not exceed features");
  const weights =
    classes === 2 && imbalance > 0 ? [1 - imbalance, imbalance] : Array(classes).fill(1 / classes);
  const centers = Array.from({ length: classes }, () =>
    Array.from({ length: informative }, () => (rng.bernoulli(0.5) ? 1 : -1) * classSep),
  );
  const mix = Array.from({ length: redundant }, () =>
    Array.from({ length: informative }, () => rng.norm()),
  );
  const X = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    let c = rng.weighted(weights);
    const inf = centers[c].map((m) => m + rng.norm());
    const red = mix.map((row) => row.reduce((s, w, j) => s + w * inf[j], 0));
    const noise = Array.from({ length: features - informative - redundant }, () => rng.norm());
    X.push([...inf, ...red, ...noise]);
    if (rng.random() < flip) c = rng.int(0, classes - 1);
    y.push(c);
  }
  const perm = rng.permutation(features);
  const cols = Array.from({ length: features }, (_, j) =>
    numCol(
      `f${j + 1}`,
      X.map((r) => r[perm[j]]),
    ),
  );
  return new Frame([...cols, catCol("label", y)]);
}

function friedman({ n = 400, variant = 1, noise = 1, seed }) {
  const rng = new Rng(`fr${variant}:${seed}`);
  const rows = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    if (variant === 1) {
      const x = Array.from({ length: 10 }, () => rng.random());
      rows.push(x);
      y.push(
        10 * Math.sin(Math.PI * x[0] * x[1]) +
          20 * (x[2] - 0.5) ** 2 +
          10 * x[3] +
          5 * x[4] +
          rng.norm() * noise,
      );
    } else if (variant === 2) {
      const x = [
        rng.uniform(0, 100),
        rng.uniform(40 * Math.PI, 560 * Math.PI),
        rng.uniform(0, 1),
        rng.uniform(1, 11),
      ];
      rows.push(x);
      y.push(Math.sqrt(x[0] ** 2 + (x[1] * x[2] - 1 / (x[1] * x[3])) ** 2) + rng.norm() * noise);
    } else {
      const x = [
        rng.uniform(0, 100),
        rng.uniform(40 * Math.PI, 560 * Math.PI),
        rng.uniform(0, 1),
        rng.uniform(1, 11),
      ];
      rows.push(x);
      y.push(Math.atan((x[1] * x[2] - 1 / (x[1] * x[3])) / x[0]) + rng.norm() * noise * 0.01);
    }
  }
  const d = rows[0].length;
  return new Frame([
    ...Array.from({ length: d }, (_, j) =>
      numCol(
        `x${j + 1}`,
        rows.map((r) => r[j]),
      ),
    ),
    numCol("y", y),
  ]);
}

function linear({ n = 300, features = 8, informative = 3, noise = 1, collinearity = 0, seed }) {
  const rng = new Rng(`lin:${seed}`);
  const coef = Array.from({ length: features }, (_, j) =>
    j < informative ? (rng.bernoulli(0.5) ? 1 : -1) * rng.uniform(1, 5) : 0,
  );
  const rows = [];
  const y = [];
  for (let i = 0; i < n; i++) {
    const shared = rng.norm();
    const x = Array.from(
      { length: features },
      () => Math.sqrt(1 - collinearity) * rng.norm() + Math.sqrt(collinearity) * shared,
    );
    rows.push(x);
    y.push(3 + x.reduce((s, v, j) => s + coef[j] * v, 0) + rng.norm() * noise);
  }
  return new Frame([
    ...Array.from({ length: features }, (_, j) =>
      numCol(
        `x${j + 1}`,
        rows.map((r) => r[j]),
      ),
    ),
    numCol("y", y),
  ]);
}

function sine({ n = 200, noise = 0.2, seed }) {
  const rng = new Rng(`sine:${seed}`);
  const x = Array.from({ length: n }, () => rng.uniform(-4, 4));
  return new Frame([
    numCol("x", x),
    numCol(
      "y",
      x.map((v) => Math.sin(v) + 0.3 * Math.sin(3 * v) + rng.norm() * noise),
    ),
  ]);
}

// Loan-default scenario with mixed types, missing values and an optional group bias for fairness work.
function credit({ n = 1500, bias = 0, missing = 0.05, seed }) {
  const rng = new Rng(`credit:${seed}`);
  const employment = ["salaried", "self-employed", "student", "unemployed", "retired"];
  const regions = ["north", "south", "east", "west", "central"];
  const cols = {
    age: [],
    income: [],
    debt_ratio: [],
    credit_years: [],
    late_payments: [],
    employment: [],
    region: [],
    gender: [],
    default: [],
  };
  for (let i = 0; i < n; i++) {
    const age = Math.round(Math.min(75, Math.max(18, rng.norm(41, 12))));
    const emp = employment[rng.weighted([0.55, 0.18, 0.08, 0.1, 0.09])];
    const gender = rng.bernoulli(0.5) ? "female" : "male";
    const income = Math.max(
      8000,
      Math.exp(rng.norm(10.6, 0.55)) *
        (emp === "unemployed" ? 0.3 : emp === "student" ? 0.4 : 1) *
        (1 + (age - 40) * 0.006),
    );
    const debt = Math.min(1.5, Math.max(0, rng.norm(0.33, 0.18)));
    const years = Math.max(0, Math.round(rng.norm((age - 18) * 0.45, 3)));
    const late = rng.poisson(Math.max(0.05, debt * 2.2 - years * 0.05));
    let z =
      -2.1 +
      3.2 * debt +
      0.45 * late -
      0.00002 * (income - 35000) -
      0.04 * years +
      (emp === "unemployed" ? 1.1 : 0) +
      (emp === "student" ? 0.4 : 0) -
      (age > 55 ? 0.3 : 0);
    z += bias * (gender === "female" ? 1 : 0);
    const def = rng.random() < sigmoid(z) ? "yes" : "no";
    const hide = (v) => (rng.random() < missing ? null : v);
    cols.age.push(age);
    cols.income.push(hide(Math.round(income)));
    cols.debt_ratio.push(Math.round(debt * 1000) / 1000);
    cols.credit_years.push(hide(years));
    cols.late_payments.push(late);
    cols.employment.push(emp);
    cols.region.push(regions[rng.int(0, 4)]);
    cols.gender.push(gender);
    cols.default.push(def);
  }
  return new Frame([
    numCol("age", cols.age),
    numCol("income", cols.income),
    numCol("debt_ratio", cols.debt_ratio),
    numCol("credit_years", cols.credit_years),
    numCol("late_payments", cols.late_payments),
    catCol("employment", cols.employment),
    catCol("region", cols.region),
    catCol("gender", cols.gender),
    catCol("default", cols.default),
  ]);
}

// Univariate series: trend + seasonality + AR noise, with planted anomalies and a level shift.
function timeseries({ n = 400, period = 24, noise = 1, anomalies = 6, levelShift = true, seed }) {
  const rng = new Rng(`ts:${seed}`);
  const values = [];
  const flags = [];
  let ar = 0;
  const shiftAt = Math.floor(n * 0.7);
  const anomalyAt = new Set(rng.sample(n, anomalies));
  for (let t = 0; t < n; t++) {
    ar = 0.6 * ar + rng.norm() * noise;
    let v =
      20 +
      0.03 * t +
      6 * Math.sin((2 * Math.PI * t) / period) +
      2 * Math.cos((4 * Math.PI * t) / period) +
      ar;
    if (levelShift && t >= shiftAt) v += 8;
    let flag = 0;
    if (anomalyAt.has(t)) {
      v += (rng.bernoulli(0.5) ? 1 : -1) * rng.uniform(9, 15) * noise;
      flag = 1;
    }
    values.push(Math.round(v * 1000) / 1000);
    flags.push(flag);
  }
  const start = Date.UTC(2024, 0, 1);
  return new Frame([
    { name: "time", type: "datetime", values: values.map((_, t) => start + t * 3600000) },
    numCol("value", values),
    catCol("is_anomaly", flags),
  ]);
}

const POS = [
  "excellent",
  "wonderful",
  "reliable",
  "fast",
  "friendly",
  "impressive",
  "smooth",
  "helpful",
  "great",
  "delightful",
];
const NEG = [
  "terrible",
  "slow",
  "unreliable",
  "rude",
  "broken",
  "disappointing",
  "confusing",
  "awful",
  "poor",
  "frustrating",
];
const NOUNS = [
  "service",
  "delivery",
  "support team",
  "interface",
  "battery",
  "installation",
  "documentation",
  "price",
  "staff",
  "update",
];
const OPEN = [
  "Honestly the",
  "Overall the",
  "I found the",
  "My experience: the",
  "In my opinion the",
  "To be fair, the",
];

function sentiment({ n = 400, noise = 0.08, seed }) {
  const rng = new Rng(`sent:${seed}`);
  const text = [];
  const label = [];
  for (let i = 0; i < n; i++) {
    let pos = rng.bernoulli(0.5);
    const parts = [];
    for (let s = 0; s < rng.int(1, 3); s++) {
      const w = pos ? POS : NEG;
      parts.push(
        `${rng.choice(OPEN)} ${rng.choice(NOUNS)} was ${rng.choice(w)}${rng.bernoulli(0.3) ? ` and ${rng.choice(w)}` : ""}.`,
      );
    }
    if (rng.bernoulli(0.25))
      parts.push(`The ${rng.choice(NOUNS)} was ${rng.choice(pos ? NEG : POS)} though.`);
    if (rng.random() < noise) pos = !pos;
    text.push(parts.join(" "));
    label.push(pos ? "positive" : "negative");
  }
  return new Frame([{ name: "text", type: "text", values: text }, catCol("sentiment", label)]);
}

// Customer segments with different covariances and scales: a clustering exercise with known membership.
function segments({ n = 600, k = 4, seed }) {
  const rng = new Rng(`seg:${seed}`);
  const profiles = Array.from({ length: k }, () => ({
    spend: rng.uniform(200, 4000),
    freq: rng.uniform(1, 30),
    recency: rng.uniform(2, 120),
    basket: rng.uniform(10, 150),
  }));
  const cols = {
    annual_spend: [],
    visits_per_month: [],
    days_since_last: [],
    avg_basket: [],
    segment: [],
  };
  for (let i = 0; i < n; i++) {
    const c = rng.int(0, k - 1);
    const p = profiles[c];
    cols.annual_spend.push(Math.max(10, Math.round(p.spend * Math.exp(rng.norm(0, 0.18)))));
    cols.visits_per_month.push(Math.max(0, Math.round((p.freq + rng.norm(0, 2)) * 10) / 10));
    cols.days_since_last.push(Math.max(0, Math.round(p.recency + rng.norm(0, 6))));
    cols.avg_basket.push(Math.max(1, Math.round((p.basket + rng.norm(0, 8)) * 100) / 100));
    cols.segment.push(`S${c + 1}`);
  }
  return new Frame([
    numCol("annual_spend", cols.annual_spend),
    numCol("visits_per_month", cols.visits_per_month),
    numCol("days_since_last", cols.days_since_last),
    numCol("avg_basket", cols.avg_basket),
    catCol("segment", cols.segment),
  ]);
}

export const GENERATORS = {
  blobs: {
    fn: blobs,
    task: "classification",
    target: "label",
    limits: { n: [20, 20000] },
    description: "Gaussian blobs on a circle; linearly separable when far apart.",
  },
  moons: {
    fn: moons,
    task: "classification",
    target: "label",
    limits: { n: [20, 20000] },
    description: "Two interleaving half circles; needs a non-linear boundary.",
  },
  circles: {
    fn: circles,
    task: "classification",
    target: "label",
    limits: { n: [20, 20000] },
    description: "A ring around a disc; fails for any linear model.",
  },
  spirals: {
    fn: spirals,
    task: "classification",
    target: "label",
    limits: { n: [20, 20000] },
    description: "Intertwined spiral arms; a hard test for networks and trees.",
  },
  xor: {
    fn: xor,
    task: "classification",
    target: "label",
    limits: { n: [20, 20000] },
    description: "The XOR pattern: no single threshold on either feature works.",
  },
  checkerboard: {
    fn: checkerboard,
    task: "classification",
    target: "label",
    limits: { n: [50, 20000] },
    description: "Alternating cells; rewards depth and locality.",
  },
  classification: {
    fn: classification,
    task: "classification",
    target: "label",
    limits: { n: [50, 50000], features: [2, 100] },
    description:
      "Informative, redundant and noise features with label flips and optional imbalance.",
  },
  friedman: {
    fn: friedman,
    task: "regression",
    target: "y",
    limits: { n: [50, 50000] },
    description: "Friedman 1-3 regression benchmarks with interactions and non-linearity.",
  },
  linear: {
    fn: linear,
    task: "regression",
    target: "y",
    limits: { n: [30, 50000], features: [1, 100] },
    description: "Linear ground truth with optional collinearity; recover the true coefficients.",
  },
  sine: {
    fn: sine,
    task: "regression",
    target: "y",
    limits: { n: [30, 20000] },
    description: "One-dimensional wave with a harmonic: a smoothing and over-fitting study.",
  },
  credit: {
    fn: credit,
    task: "classification",
    target: "default",
    limits: { n: [100, 50000] },
    description: "Loan default with mixed types, missing values and an adjustable gender bias.",
  },
  timeseries: {
    fn: timeseries,
    task: "forecasting",
    target: "value",
    limits: { n: [60, 20000] },
    description: "Trend + seasonality + AR noise, planted anomalies and a level shift.",
  },
  sentiment: {
    fn: sentiment,
    task: "classification",
    target: "sentiment",
    limits: { n: [40, 20000] },
    description: "Templated product reviews with contrastive clauses and label noise.",
  },
  segments: {
    fn: segments,
    task: "clustering",
    target: "segment",
    limits: { n: [40, 20000] },
    description: "Customer segments with known membership for clustering.",
  },
};

export function generate(kind, params = {}) {
  const g = GENERATORS[kind];
  if (!g)
    throw new DataError(`Unknown generator "${kind}"`, { available: Object.keys(GENERATORS) });
  const p = { seed: "ailab", ...params };
  if (params.n !== undefined) p.n = clampInt(params.n, g.limits.n[0], g.limits.n[1], "n");
  if (params.features !== undefined && g.limits.features)
    p.features = clampInt(params.features, g.limits.features[0], g.limits.features[1], "features");
  if (kind === "friedman" && ![1, 2, 3].includes(Number(p.variant ?? 1)))
    throw new DataError("variant must be 1, 2 or 3");
  return { frame: g.fn(p), task: g.task, target: g.target, description: g.description };
}
