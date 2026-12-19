// Helpers shared by the long-running tasks. The central rule: the design plan (imputation values, scaling, category
// vocabularies, target encodings) is fitted on the TRAINING rows only and then applied to held-out rows, so nothing
// from the test set can leak into preprocessing.
import { Rng } from "./rng.mjs";
import { fitPlan, applyPlanToFrame, encodeLabels, sortClasses } from "./preprocess.mjs";
import { trainTestSplit, DataError } from "./dataset.mjs";
import {
  metricsFor,
  score,
  classificationReport,
  rocCurve,
  prCurve,
  calibration,
  regressionReport,
  confusionMatrix,
  bootstrapCI,
  aucRoc,
  accuracy,
  rmse,
  defaultMetric,
  isHigherBetter,
} from "./metrics.mjs";
import { quantile, argmax, mean, round } from "./linalg.mjs";

export function detectTask(frame, target, requested = "auto") {
  if (requested && requested !== "auto") return requested;
  const col = frame.col(target);
  if (col.type === "numeric")
    return new Set(col.values.filter((v) => v !== null)).size > 12
      ? "regression"
      : "classification";
  return "classification";
}

// Split a frame into train / test frames. method: random (stratified for classification), time, or group.
export function splitFrame(
  frame,
  {
    target,
    task,
    method = "random",
    testSize = 0.2,
    seed = "split",
    timeColumn = null,
    groupColumn = null,
  },
) {
  const rng = new Rng(seed);
  const tcol = frame.col(target);
  const rows = [];
  for (let i = 0; i < frame.nrows; i++) if (tcol.values[i] !== null) rows.push(i);
  if (rows.length < 10)
    throw new DataError(
      "At least 10 rows with a target value are needed to train and evaluate a model",
    );
  let train;
  let test;
  if (method === "time") {
    let order = rows;
    if (timeColumn) {
      const c = frame.col(timeColumn);
      order = [...rows].sort((a, b) => (c.values[a] ?? 0) - (c.values[b] ?? 0));
    }
    const cut = Math.floor(order.length * (1 - testSize));
    train = order.slice(0, cut);
    test = order.slice(cut);
  } else if (method === "group") {
    if (!groupColumn) throw new DataError("Group splitting needs a groupColumn");
    const g = frame.col(groupColumn);
    const groups = [...new Set(rows.map((i) => g.values[i]))];
    rng.shuffle(groups);
    const wanted = Math.round(rows.length * testSize);
    const testGroups = new Set();
    let count = 0;
    for (const grp of groups) {
      if (count >= wanted) break;
      testGroups.add(grp);
      count += rows.filter((i) => g.values[i] === grp).length;
    }
    test = rows.filter((i) => testGroups.has(g.values[i]));
    train = rows.filter((i) => !testGroups.has(g.values[i]));
  } else {
    const labels = task === "classification" ? rows.map((i) => String(tcol.values[i])) : null;
    const s = trainTestSplit(rows.length, { testSize, stratify: labels, rng });
    train = s.train.map((i) => rows[i]);
    test = s.test.map((i) => rows[i]);
  }
  if (!train.length || !test.length)
    throw new DataError(
      "The split left an empty train or test set; adjust testSize or the split method",
    );
  return { train, test };
}

export function prepareSupervised(frame, spec) {
  const target = spec.target;
  if (!target) throw new DataError("Choose a target column");
  const task = detectTask(frame, target, spec.task);
  const sp = spec.split || {};
  const { train, test } = splitFrame(frame, {
    target,
    task,
    method: sp.method || "random",
    testSize: sp.testSize ?? 0.2,
    seed: `${spec.seed || "ailab"}/split`,
    timeColumn: sp.timeColumn,
    groupColumn: sp.groupColumn,
  });
  const trainFrame = frame.take(train);
  const testFrame = frame.take(test);
  const fitted = fitPlan(trainFrame, {
    ...(spec.preprocessing || {}),
    target,
    task,
    features: spec.features,
    exclude: spec.exclude,
  });
  const warnings = [];
  let Xte = applyPlanToFrame(fitted.plan, testFrame);
  let yte;
  if (task === "classification") {
    const known = new Set(fitted.plan.classes);
    const tl = testFrame.col(target).values.map((v) => String(v));
    const keep = tl.map((l, i) => (known.has(l) ? i : -1)).filter((i) => i >= 0);
    if (keep.length < tl.length)
      warnings.push(
        `${tl.length - keep.length} test rows were dropped because their class never appears in the training split.`,
      );
    Xte = keep.map((i) => Xte[i]);
    yte = encodeLabels(
      fitted.plan,
      keep.map((i) => tl[i]),
    );
  } else yte = Float64Array.from(testFrame.col(target).values);
  if (task === "classification") {
    const counts = new Map();
    for (const c of fitted.y) counts.set(c, (counts.get(c) || 0) + 1);
    const minor = Math.min(...counts.values());
    if (minor < 10)
      warnings.push(
        `The rarest class has only ${minor} training rows; its metrics will be unreliable.`,
      );
  }
  if (frame.nrows < 200)
    warnings.push(
      `Only ${frame.nrows} rows: expect noisy metrics. Cross-validation gives a steadier estimate.`,
    );
  return {
    task,
    plan: fitted.plan,
    Xtr: fitted.X,
    ytr: fitted.y,
    Xte,
    yte,
    nClasses: fitted.classes?.length || 0,
    labels: fitted.classes ? fitted.classes.map((_, k) => k) : null,
    trainFrame,
    testFrame,
    trainRows: train,
    testRows: test,
    warnings,
  };
}

export const asData = (d) => ({
  X: d.Xtr,
  y: d.ytr,
  task: d.task,
  nClasses: d.nClasses,
  labels: d.labels,
});

// Full test-set evaluation with the curves the UI draws.
export function evaluateModel(est, d, { bootstrap = true, seed = "eval" } = {}) {
  const task = d.task;
  const pred = est.evaluate(d.Xte, d.labels);
  const metrics = {};
  for (const m of metricsFor(task)) {
    const v = score(m, task === "classification" ? d.yte : Array.from(d.yte), pred);
    if (Number.isFinite(v)) metrics[m] = v;
  }
  if (task === "regression") {
    const y = Array.from(d.yte);
    const report = regressionReport(y, pred.value, d.Xte[0].length);
    const n = y.length;
    const take = Array.from({ length: Math.min(300, n) }, (_, i) =>
      Math.floor((i * n) / Math.min(300, n)),
    );
    const out = {
      metrics,
      report,
      scatter: take.map((i) => ({
        actual: y[i],
        predicted: pred.value[i],
        residual: y[i] - pred.value[i],
      })),
    };
    if (bootstrap && n >= 30)
      out.rmseCI = bootstrapCI((a, b) => rmse(a, b), y, pred.value, {
        iterations: 200,
        rng: new Rng(seed),
      });
    return out;
  }
  const report = classificationReport(d.yte, pred.label, d.labels);
  const out = { metrics, report };
  if (pred.proba) {
    out.calibration = calibration(d.yte, pred.proba, 10);
    if (d.nClasses === 2) {
      const p1 = pred.proba.map((p) => p[1]);
      const roc = rocCurve(d.yte, p1);
      const thin = (arr, k = 120) =>
        arr.length <= k
          ? arr
          : arr.filter((_, i) => i % Math.ceil(arr.length / k) === 0 || i === arr.length - 1);
      out.roc = { fpr: thin(roc.fpr), tpr: thin(roc.tpr), auc: roc.auc };
      const pr = prCurve(d.yte, p1);
      out.pr = { precision: thin(pr.precision), recall: thin(pr.recall), ap: pr.ap };
      out.scoreHistogram = histogramByClass(d.yte, p1);
    }
  }
  if (bootstrap && d.yte.length >= 30)
    out.accuracyCI = bootstrapCI(
      (a, b) => accuracy(a, b),
      Array.from(d.yte),
      Array.from(pred.label),
      { iterations: 200, rng: new Rng(seed) },
    );
  return out;
}

function histogramByClass(y, p, bins = 20) {
  const neg = new Array(bins).fill(0);
  const pos = new Array(bins).fill(0);
  p.forEach((v, i) => {
    const b = Math.min(bins - 1, Math.floor(v * bins));
    (y[i] === 1 ? pos : neg)[b]++;
  });
  return { bins, negative: neg, positive: pos };
}

// Training background kept with the model so that served explanations have a reference distribution.
export function sampleBackground(X, n = 80, seed = "bg") {
  if (X.length <= n) return X.map((r) => Array.from(r));
  return new Rng(seed).sample(X.length, n).map((i) => Array.from(X[i]));
}

// Split-conformal half-width for regression: the (1 - alpha) quantile of absolute residuals on held-out data.
export function conformalWidth(est, X, y, alpha = 0.1) {
  const pred = est.predictValues(X);
  const res = Array.from(y, (v, i) => Math.abs(v - pred[i]));
  const k = Math.min(1, Math.ceil((res.length + 1) * (1 - alpha)) / res.length);
  return { q: quantile(res, k), coverage: 1 - alpha, n: res.length };
}

export function topImportance(names, values, k = 15) {
  if (!values) return [];
  return values
    .map((v, j) => ({ feature: names[j], importance: v }))
    .sort((a, b) => b.importance - a.importance)
    .slice(0, k);
}

export const primaryMetric = (task, requested) => requested || defaultMetric(task);
export { isHigherBetter, argmax, mean, round, confusionMatrix, aucRoc, sortClasses };
