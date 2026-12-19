// A42 ANA — pure rules for completion prediction (plain logistic regression), validation (accuracy, precision, recall, F1, Brier, AUC, calibration), drift monitoring and fairness review. No database imports; deterministic (no random numbers).
export const FEATURES = [
  "attendancePct",
  "avgMarkPct",
  "lessonCompletionPct",
  "onTimeSubmissionPct",
  "daysSinceActivity",
] as const;
export type FeatureName = (typeof FEATURES)[number];
export type Row = Record<FeatureName, number>;
export type Labelled = { id: string; x: Row; y: 0 | 1; groups?: Record<string, string> };
export const FEATURE_LABEL: Record<FeatureName, string> = {
  attendancePct: "attendance",
  avgMarkPct: "average mark",
  lessonCompletionPct: "lesson completion",
  onTimeSubmissionPct: "on-time submissions",
  daysSinceActivity: "days since last activity",
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const sigmoid = (z: number) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));
export type Standardisation = Record<FeatureName, { mean: number; sd: number }>;
export function fitStandardisation(rows: Row[]): Standardisation {
  const o = {} as Standardisation;
  for (const f of FEATURES) {
    const v = rows.map((r) => r[f]);
    const m = v.reduce((a, b) => a + b, 0) / (v.length || 1);
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length || 1));
    o[f] = { mean: m, sd: sd > 1e-9 ? sd : 1 };
  }
  return o;
}
const vec = (x: Row, s: Standardisation) => FEATURES.map((f) => (x[f] - s[f].mean) / s[f].sd);
export type Weights = { bias: number; w: Record<FeatureName, number> };
export function trainLogistic(
  data: Labelled[],
  s: Standardisation,
  opts: { epochs?: number; lr?: number; l2?: number } = {},
): Weights {
  const epochs = opts.epochs ?? 400,
    lr = opts.lr ?? 0.3,
    l2 = opts.l2 ?? 0.01;
  const n = data.length;
  let b = 0;
  const w = FEATURES.map(() => 0);
  const X = data.map((d) => vec(d.x, s));
  for (let e = 0; e < epochs; e++) {
    let gb = 0;
    const gw = w.map(() => 0);
    for (let i = 0; i < n; i++) {
      const p = sigmoid(b + X[i].reduce((a, v, k) => a + v * w[k], 0));
      const err = p - data[i].y;
      gb += err;
      for (let k = 0; k < w.length; k++) gw[k] += err * X[i][k];
    }
    b -= (lr * gb) / n;
    for (let k = 0; k < w.length; k++) w[k] -= lr * (gw[k] / n + l2 * w[k]);
  }
  return {
    bias: r3(b),
    w: Object.fromEntries(FEATURES.map((f, k) => [f, r3(w[k])])) as Record<FeatureName, number>,
  };
}
export const predict = (m: Weights, s: Standardisation, x: Row) => {
  const v = vec(x, s);
  return sigmoid(m.bias + v.reduce((a, z, k) => a + z * m.w[FEATURES[k]], 0));
};
export function explain(m: Weights, s: Standardisation, x: Row, top = 3) {
  const v = vec(x, s);
  return FEATURES.map((f, k) => ({
    feature: f,
    label: FEATURE_LABEL[f],
    value: x[f],
    effect: r3(v[k] * m.w[f]),
  }))
    .sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect))
    .slice(0, top)
    .map((e) => ({
      ...e,
      direction: e.effect >= 0 ? "raises" : "lowers",
      text: `${e.label} (${Math.round(e.value * 10) / 10}) ${e.effect >= 0 ? "raises" : "lowers"} the chance of completing`,
    }));
}
export const band = (p: number) =>
  p >= 0.75 ? "on_track" : p >= 0.5 ? "watch" : p >= 0.3 ? "at_risk" : "high_risk";
/** Deterministic split: every k-th row goes to the test set, so reruns on the same data give the same metrics. */
export function split<T>(rows: T[], testEvery = 4) {
  const train: T[] = [],
    test: T[] = [];
  rows.forEach((r, i) => (i % testEvery === testEvery - 1 ? test : train).push(r));
  return { train, test };
}
export function auc(scores: { p: number; y: number }[]) {
  const pos = scores.filter((s) => s.y === 1),
    neg = scores.filter((s) => s.y === 0);
  if (!pos.length || !neg.length) return null;
  let wins = 0;
  for (const a of pos) for (const b of neg) wins += a.p > b.p ? 1 : a.p === b.p ? 0.5 : 0;
  return r3(wins / (pos.length * neg.length));
}
export type Metrics = {
  n: number;
  accuracy: number;
  precision: number | null;
  recall: number | null;
  f1: number | null;
  brier: number;
  auc: number | null;
  baselineAccuracy: number;
  confusion: { tp: number; fp: number; tn: number; fn: number };
  calibration: { bin: string; n: number; predicted: number; actual: number }[];
  threshold: number;
};
export function evaluate(
  model: Weights,
  s: Standardisation,
  test: Labelled[],
  threshold = 0.5,
): Metrics {
  const sc = test.map((d) => ({ p: predict(model, s, d.x), y: d.y }));
  let tp = 0,
    fp = 0,
    tn = 0,
    fn = 0;
  for (const x of sc) {
    const pred = x.p >= threshold ? 1 : 0;
    if (pred && x.y) tp++;
    else if (pred && !x.y) fp++;
    else if (!pred && !x.y) tn++;
    else fn++;
  }
  const n = sc.length;
  const prec = tp + fp ? r3(tp / (tp + fp)) : null,
    rec = tp + fn ? r3(tp / (tp + fn)) : null;
  const base = n
    ? Math.max(sc.filter((x) => x.y === 1).length, sc.filter((x) => x.y === 0).length) / n
    : 0;
  const bins = [
    [0, 0.2],
    [0.2, 0.4],
    [0.4, 0.6],
    [0.6, 0.8],
    [0.8, 1.0001],
  ].map(([a, b]) => {
    const g = sc.filter((x) => x.p >= a && x.p < b);
    return {
      bin: `${Math.round(a * 100)}–${Math.min(100, Math.round(b * 100))}%`,
      n: g.length,
      predicted: g.length ? r3(g.reduce((t, x) => t + x.p, 0) / g.length) : 0,
      actual: g.length ? r3(g.reduce((t, x) => t + x.y, 0) / g.length) : 0,
    };
  });
  return {
    n,
    accuracy: n ? r3((tp + tn) / n) : 0,
    precision: prec,
    recall: rec,
    f1: prec != null && rec != null && prec + rec > 0 ? r3((2 * prec * rec) / (prec + rec)) : null,
    brier: n ? r3(sc.reduce((t, x) => t + (x.p - x.y) ** 2, 0) / n) : 0,
    auc: auc(sc),
    baselineAccuracy: r3(base),
    confusion: { tp, fp, tn, fn },
    calibration: bins,
    threshold,
  };
}
export const MIN_TRAIN = 40,
  MIN_TEST = 10;
export function trainingProblem(rows: Labelled[]) {
  const pos = rows.filter((r) => r.y === 1).length;
  if (rows.length < MIN_TRAIN + MIN_TEST)
    return `Need at least ${MIN_TRAIN + MIN_TEST} past learners with a known outcome to train and validate (have ${rows.length}).`;
  if (pos < 5 || rows.length - pos < 5)
    return "Need at least 5 completers and 5 non-completers in the history.";
  return null;
}
export function usable(m: Metrics) {
  const reasons: string[] = [];
  if (m.accuracy < m.baselineAccuracy + 0.02)
    reasons.push("no better than always guessing the common outcome");
  if ((m.recall ?? 0) < 0.5)
    reasons.push("misses half or more of the learners who do not complete");
  if (m.brier > 0.25) reasons.push("probabilities are poorly calibrated (Brier above 0.25)");
  return { usable: !reasons.length, reasons };
}
/* positive class here is "completes", so recall of risk is the true-negative rate; expose that explicitly for staff */
export const riskRecall = (m: Metrics) =>
  m.confusion.tn + m.confusion.fp ? r3(m.confusion.tn / (m.confusion.tn + m.confusion.fp)) : null;

/* ANA039 drift + monitoring */
export type FeatureStats = Record<FeatureName, { mean: number; sd: number; bins: number[] }>;
const EDGES = [0, 20, 40, 60, 80, 100.0001];
const binOf = (f: FeatureName, v: number, max: number) => {
  const t = f === "daysSinceActivity" ? (clamp(v, 0, max) / (max || 1)) * 100 : clamp(v, 0, 100);
  const i = EDGES.findIndex((e, k) => t >= e && t < EDGES[k + 1]);
  return i < 0 ? 4 : i;
};
export function featureStats(rows: Row[]): FeatureStats {
  const o = {} as FeatureStats;
  const maxDays = Math.max(30, ...rows.map((r) => r.daysSinceActivity));
  for (const f of FEATURES) {
    const v = rows.map((r) => r[f]),
      m = v.reduce((a, b) => a + b, 0) / (v.length || 1);
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length || 1));
    const bins = [0, 0, 0, 0, 0];
    for (const x of v) bins[binOf(f, x, maxDays)]++;
    o[f] = { mean: r3(m), sd: r3(sd), bins: bins.map((b) => r3(b / (v.length || 1))) };
  }
  return o;
}
export function psi(expected: number[], actual: number[]) {
  let t = 0;
  for (let i = 0; i < expected.length; i++) {
    const e = Math.max(expected[i], 0.0001),
      a = Math.max(actual[i], 0.0001);
    t += (a - e) * Math.log(a / e);
  }
  return r3(t);
}
export const PSI_WARN = 0.1,
  PSI_ALERT = 0.25;
export function driftReport(train: FeatureStats, now: Row[]) {
  const maxDays = Math.max(30, ...now.map((r) => r.daysSinceActivity));
  const cur = featureStats(now);
  const per = FEATURES.map((f) => ({
    feature: f,
    label: FEATURE_LABEL[f],
    psi: psi(train[f].bins, cur[f].bins),
    trainMean: train[f].mean,
    currentMean: cur[f].mean,
  }));
  void maxDays;
  const worst = Math.max(0, ...per.map((p) => p.psi));
  return {
    perFeature: per,
    score: worst,
    level: worst >= PSI_ALERT ? "alert" : worst >= PSI_WARN ? "warn" : "ok",
    flag: worst >= PSI_ALERT,
  };
}
export function monitoringSummary(
  runs: {
    version: number;
    trainedAt: Date;
    metrics: Metrics;
    driftScore: number;
    driftFlag: boolean;
  }[],
  now: Date,
  maxAgeDays = 120,
) {
  const latest = runs[0];
  const issues: string[] = [];
  if (!latest)
    return {
      status: "no_model",
      issues: ["No model has been trained yet."],
      trend: [] as { version: number; accuracy: number; brier: number }[],
    };
  const age = Math.floor((now.getTime() - latest.trainedAt.getTime()) / 86_400_000);
  if (age > maxAgeDays) issues.push(`Model is ${age} days old; retrain every ${maxAgeDays} days.`);
  if (latest.driftFlag)
    issues.push(`Learner data has drifted from training data (PSI ${latest.driftScore}).`);
  const prev = runs[1];
  if (prev && latest.metrics.accuracy < prev.metrics.accuracy - 0.05)
    issues.push(`Accuracy fell from ${prev.metrics.accuracy} to ${latest.metrics.accuracy}.`);
  const u = usable(latest.metrics);
  if (!u.usable) issues.push(...u.reasons.map((x) => `Model is ${x}.`));
  return {
    status: issues.length ? "attention" : "healthy",
    issues,
    ageDays: age,
    trend: runs
      .slice()
      .reverse()
      .map((r) => ({ version: r.version, accuracy: r.metrics.accuracy, brier: r.metrics.brier })),
  };
}
/** Live validation: stored predictions compared with what really happened. */
export function liveValidation(scores: { probability: number; outcome: string | null }[]) {
  const done = scores.filter((s) => s.outcome === "completed" || s.outcome === "not_completed");
  if (done.length < MIN_TEST)
    return {
      n: done.length,
      enough: false,
      note: `Only ${done.length} resolved predictions; need ${MIN_TEST} before judging live accuracy.`,
    };
  const m = done.map((s) => ({ p: s.probability, y: s.outcome === "completed" ? 1 : 0 }));
  const acc = m.filter((x) => (x.p >= 0.5 ? 1 : 0) === x.y).length / m.length;
  return {
    n: m.length,
    enough: true,
    accuracy: r3(acc),
    brier: r3(m.reduce((t, x) => t + (x.p - x.y) ** 2, 0) / m.length),
    auc: auc(m),
    note: "Compared against actual outcomes.",
  };
}

/* ANA040 fairness */
export type FairGroup = {
  group: string;
  n: number;
  shown: boolean;
  completionRate?: number;
  predictedAtRiskRate?: number;
  falseAlarmRate?: number | null;
  missedRiskRate?: number | null;
  meanPredicted?: number;
  accuracy?: number;
};
export const MIN_GROUP = 10;
export function fairnessByGroup(
  rows: { p: number; y: number; group: string }[],
  minGroup = MIN_GROUP,
  threshold = 0.5,
) {
  const names = [...new Set(rows.map((r) => r.group))].sort();
  const groups: FairGroup[] = names.map((g) => {
    const r = rows.filter((x) => x.group === g);
    if (r.length < minGroup) return { group: g, n: r.length, shown: false };
    const risk = (x: { p: number }) => x.p < threshold;
    const failed = r.filter((x) => x.y === 0),
      passed = r.filter((x) => x.y === 1);
    return {
      group: g,
      n: r.length,
      shown: true,
      completionRate: r3(passed.length / r.length),
      predictedAtRiskRate: r3(r.filter(risk).length / r.length),
      falseAlarmRate: passed.length >= 3 ? r3(passed.filter(risk).length / passed.length) : null,
      missedRiskRate:
        failed.length >= 3 ? r3(failed.filter((x) => !risk(x)).length / failed.length) : null,
      meanPredicted: r3(r.reduce((t, x) => t + x.p, 0) / r.length),
      accuracy: r3(r.filter((x) => (x.p >= threshold ? 1 : 0) === x.y).length / r.length),
    };
  });
  const shown = groups.filter((g) => g.shown);
  const flags: { metric: string; gap: number; high: string; low: string; message: string }[] = [];
  for (const [metric, label, limit] of [
    ["falseAlarmRate", "learners who complete are wrongly flagged at risk", 0.15],
    ["missedRiskRate", "learners who do not complete are missed", 0.15],
    ["accuracy", "accuracy", 0.1],
  ] as [keyof FairGroup, string, number][]) {
    const v = shown.filter((g) => typeof g[metric] === "number");
    if (v.length < 2) continue;
    const hi = v.reduce((a, b) => ((a[metric] as number) >= (b[metric] as number) ? a : b)),
      lo = v.reduce((a, b) => ((a[metric] as number) <= (b[metric] as number) ? a : b));
    const gap = r3((hi[metric] as number) - (lo[metric] as number));
    if (gap > limit)
      flags.push({
        metric: String(metric),
        gap,
        high: hi.group,
        low: lo.group,
        message: `${label}: ${hi.group} ${Math.round((hi[metric] as number) * 100)}% vs ${lo.group} ${Math.round((lo[metric] as number) * 100)}% (gap ${Math.round(gap * 100)} points, limit ${Math.round(limit * 100)})`,
      });
  }
  return { groups, suppressed: groups.filter((g) => !g.shown).map((g) => g.group), flags };
}
export const FAIR_LIMITS =
  "A gap flags a difference to investigate, not proof of bias or of fairness. Groups smaller than the minimum are hidden because their rates are too noisy to read. Only the grouping fields held on the learner record are compared (programme, intake, study mode); other protected characteristics are not recorded, so differences by them cannot be seen. Group differences can come from different course content or support, not only from the model. Predictions should support a conversation with the learner, never a decision about them on their own.";
export const GROUP_FIELDS = ["programme", "intake", "studyMode"] as const;
export const fairDecisionProblem = (d: string, note: string) =>
  !["accepted", "needs_work", "retire_model"].includes(d)
    ? "Decision: accepted, needs_work or retire_model."
    : d !== "accepted" && note.trim().length < 10
      ? "Explain the decision in at least 10 characters."
      : null;
