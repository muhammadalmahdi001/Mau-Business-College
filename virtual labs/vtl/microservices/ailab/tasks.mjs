// Task implementations executed inside worker threads. Each task is `async (spec, ctx) => result`, where ctx offers
// progress / metric / event streaming, cooperative cancellation and read access to the learner's datasets and models.
// Tasks never touch the registry or the audit log directly: they return a bundle and the main thread registers it.
import { Rng } from "./rng.mjs";
import { Estimator, ALGORITHMS, loadEstimator } from "./models.mjs";
import { autoFit, loadServable, EnsembleModel } from "./automl.mjs";
import {
  crossValidate,
  hyperSearch,
  learningCurve,
  compareCv,
  permutationTest,
} from "./validation.mjs";
import { profileFrame, Frame, DataError } from "./dataset.mjs";
import { applyPlanToFrame, fitPlan, encodeLabels, transformRecords } from "./preprocess.mjs";
import {
  permutationImportance,
  globalShap,
  shapleyValues,
  partialDependence,
  partialDependence2D,
  interactionH,
  limeExplain,
  counterfactual,
  surrogateTree,
  calibrateBinary,
  predictorFor,
} from "./explain.mjs";
import { featureDrift, domainClassifierDrift } from "./drift.mjs";
import {
  fairnessReport,
  thresholdOptimizer,
  reweighing,
  intersect,
  applyThresholds,
} from "./fairness.mjs";
import {
  bestThreshold,
  metricsFor,
  defaultMetric,
  isHigherBetter,
  binaryAtThreshold,
} from "./metrics.mjs";
import { trainTestSplit } from "./dataset.mjs";
import {
  prepareSupervised,
  asData,
  evaluateModel,
  sampleBackground,
  conformalWidth,
  topImportance,
} from "./taskutil.mjs";
import { mean, argmax, round } from "./linalg.mjs";

const seedOf = (spec) => String(spec.seed ?? "ailab");

// Translate the progress payloads of the different estimators into a common metric stream.
function progressBridge(ctx) {
  return (p) => {
    if (p.round !== undefined) {
      ctx.metric("train_loss", p.train, p.round);
      if (p.validation != null) ctx.metric("val_loss", p.validation, p.round);
    } else if (p.trees !== undefined) {
      if (p.oobScore != null) ctx.metric("oob_score", p.oobScore, p.trees);
    } else if (p.iter !== undefined && p.loss !== undefined) ctx.metric("loss", p.loss, p.iter);
    else if (p.pair !== undefined)
      ctx.log(
        `SVM pair ${p.pair}/${p.of}: ${p.supportVectors} support vectors after ${p.iterations} iterations`,
      );
  };
}

function epochBridge(ctx, task) {
  return (r) => {
    ctx.metric("train_loss", r.trainLoss, r.epoch);
    if (r.valLoss != null) ctx.metric("val_loss", r.valLoss, r.epoch);
    if (r.valMetric != null)
      ctx.metric(task === "classification" ? "val_accuracy" : "val_rmse", r.valMetric, r.epoch);
    ctx.metric("lr", r.lr, r.epoch);
    ctx.metric("grad_norm", r.gradNorm, r.epoch);
  };
}

export function makeBundle(est, d, extra = {}) {
  const importance = est.importance ? est.importance() : null;
  return {
    estimator: est.toJSON(),
    plan: d.plan,
    background: sampleBackground(d.Xtr, 80, "bg"),
    calibrator: extra.calibrator || null,
    threshold: extra.threshold ?? null,
    conformal: extra.conformal || null,
    explain: { importance: topImportance(d.plan.featureNames, importance, 25) },
    evaluation: extra.evaluation ? { metrics: extra.evaluation.metrics, split: extra.split } : null,
    warnings: d.warnings,
    card: { intendedUse: extra.intendedUse || "" },
  };
}

// ---------------------------------------------------------------------------------------------
async function profileTask(spec, ctx) {
  const frame = ctx.frame(spec.datasetId);
  ctx.progress(0.2, "Profiling columns");
  return {
    profile: profileFrame(frame, { target: spec.target || ctx.datasetMeta(spec.datasetId).target }),
  };
}

// ---------------------------------------------------------------------------------------------
export async function trainTask(spec, ctx) {
  const t0 = Date.now();
  const seed = seedOf(spec);
  const frame = ctx.frame(spec.datasetId);
  const dmeta = ctx.datasetMeta(spec.datasetId);
  ctx.progress(0.03, "Splitting data and fitting the preprocessing plan on the training rows");
  const d = prepareSupervised(frame, { ...spec, seed });
  const algorithm = spec.algorithm || "forest";
  if (!ALGORITHMS[algorithm])
    throw new DataError(`Unknown algorithm "${algorithm}"`, { available: Object.keys(ALGORITHMS) });
  ctx.event("data", {
    rows: frame.nrows,
    train: d.Xtr.length,
    test: d.Xte.length,
    features: d.plan.featureNames.length,
    task: d.task,
    classes: d.plan.classes,
    warnings: d.warnings,
  });

  // Optional hold-out carved from training rows for calibration, threshold selection and conformal intervals.
  const wantsHoldout =
    (spec.calibrate && d.task === "classification" && d.nClasses === 2) ||
    (spec.threshold && d.task === "classification" && d.nClasses === 2) ||
    (spec.conformal && d.task === "regression");
  let fitX = d.Xtr;
  let fitY = d.ytr;
  let hold = null;
  if (wantsHoldout && d.Xtr.length >= 60) {
    const s = trainTestSplit(d.Xtr.length, {
      testSize: 0.25,
      stratify: d.task === "classification" ? Array.from(d.ytr) : null,
      rng: new Rng(`${seed}/hold`),
    });
    fitX = s.train.map((i) => d.Xtr[i]);
    fitY =
      d.task === "classification"
        ? Int32Array.from(s.train, (i) => d.ytr[i])
        : Float64Array.from(s.train, (i) => d.ytr[i]);
    hold = {
      X: s.test.map((i) => d.Xtr[i]),
      y:
        d.task === "classification"
          ? Int32Array.from(s.test, (i) => d.ytr[i])
          : Float64Array.from(s.test, (i) => d.ytr[i]),
    };
  }

  const est = new Estimator(algorithm, d.task, spec.params || {}, seed);
  ctx.progress(0.1, `Training ${ALGORITHMS[algorithm].name}`);
  est.fit(fitX, fitY, {
    nClasses: d.nClasses,
    shouldStop: ctx.cancelled,
    onProgress: progressBridge(ctx),
    onEpoch: epochBridge(ctx, d.task),
  });
  if (ctx.cancelled()) throw new DataError("Training was cancelled");
  ctx.progress(0.6, "Evaluating on the held-out test set");

  let calibrator = null;
  let threshold = null;
  let conformal = null;
  const extra = {};
  if (hold && d.task === "classification") {
    if (spec.calibrate) {
      const half = Math.floor(hold.X.length / 2);
      const res = calibrateBinary(
        est,
        { X: hold.X.slice(0, half), y: Array.from(hold.y.slice(0, half)) },
        { X: hold.X.slice(half), y: Array.from(hold.y.slice(half)) },
      );
      calibrator = res.calibrator;
      extra.calibration = res.results;
      extra.calibratorKind = res.best;
    }
    if (spec.threshold) {
      let p = est.predictProba(hold.X).map((q) => q[1]);
      if (calibrator) p = calibrator.transform(p);
      const best = bestThreshold(Array.from(hold.y), p, {
        criterion:
          spec.threshold.criterion || spec.threshold === true
            ? spec.threshold.criterion || "f1"
            : spec.threshold,
        cost: spec.threshold.cost,
      });
      threshold = best.threshold;
      extra.threshold = {
        value: threshold,
        criterion: best.criterion,
        holdout: { precision: best.precision, recall: best.recall, f1: best.f1 },
      };
    }
  }
  if (hold && d.task === "regression" && spec.conformal) {
    conformal = conformalWidth(est, hold.X, hold.y, spec.conformal.alpha || 0.1);
    extra.conformal = conformal;
  }

  let evaluation = evaluateModel(est, d, { seed });
  if (calibrator || threshold !== null) {
    // Re-score the test set the way the served model will: calibrated probabilities at the chosen threshold.
    const p = est.predictProba(d.Xte).map((q) => q[1]);
    const cp = calibrator ? calibrator.transform(p) : p;
    const th = threshold ?? 0.5;
    const op = binaryAtThreshold(Array.from(d.yte), cp, th);
    evaluation.operatingPoint = { threshold: th, calibrated: !!calibrator, ...op };
  }
  if (conformal && d.task === "regression") {
    const pred = est.predictValues(d.Xte);
    const covered =
      Array.from(d.yte).filter((v, i) => Math.abs(v - pred[i]) <= conformal.q).length /
      d.yte.length;
    evaluation.conformal = {
      halfWidth: conformal.q,
      targetCoverage: conformal.coverage,
      observedCoverage: covered,
    };
  }
  for (const [k, v] of Object.entries(evaluation.metrics)) ctx.metric(`test_${k}`, v, 0);

  let cv = null;
  if (spec.cv && spec.cv.k) {
    ctx.progress(0.7, `${spec.cv.k}-fold cross-validation on the training split`);
    cv = crossValidate(asData(d), algorithm, est.params, {
      k: Math.min(10, spec.cv.k),
      metrics: [spec.metric || defaultMetric(d.task)],
      seed: `${seed}/cv`,
      keepOof: false,
      shouldStop: ctx.cancelled,
      onFold: (f) => ctx.event("cv.fold", { fold: f.fold, scores: f.scores }),
    });
    for (const [m, s] of Object.entries(cv.summary)) {
      ctx.metric(`cv_${m}`, s.mean, 0);
      ctx.metric(`cv_${m}_std`, s.std, 0);
    }
  }

  let importance = null;
  if (spec.importance !== false && d.Xte.length >= 10) {
    ctx.progress(0.85, "Computing permutation importance");
    importance = permutationImportance(
      est,
      { X: d.Xte, y: d.yte, task: d.task, labels: d.labels },
      {
        metric: spec.metric || defaultMetric(d.task),
        repeats: 3,
        featureNames: d.plan.featureNames,
        seed: `${seed}/perm`,
        onFeature: (p) => {
          if (p.done % 5 === 0)
            ctx.progress(0.85 + 0.1 * (p.done / p.of), "Computing permutation importance");
        },
      },
    );
  }

  let learning = null;
  if (spec.learningCurve) {
    ctx.progress(0.93, "Learning curve");
    learning = learningCurve(asData(d), algorithm, est.params, {
      k: 3,
      metric: spec.metric,
      seed: `${seed}/lc`,
      onPoint: (p) => ctx.event("learning.point", p),
    });
  }

  const bundle = makeBundle(est, d, {
    calibrator: calibrator?.toJSON(),
    threshold,
    conformal,
    evaluation,
    split: { train: d.Xtr.length, test: d.Xte.length },
    intendedUse: spec.intendedUse,
  });
  const headline = spec.metric || defaultMetric(d.task);
  return {
    task: d.task,
    algorithm,
    params: est.params,
    headline: { metric: headline, value: evaluation.metrics[headline] },
    metrics: evaluation.metrics,
    evaluation,
    cv,
    importance,
    learningCurve: learning,
    ...(Object.keys(extra).length ? { postprocessing: extra } : {}),
    nativeImportance: topImportance(d.plan.featureNames, est.importance(), 15),
    classes: d.plan.classes,
    features: d.plan.featureNames,
    split: { train: d.Xtr.length, test: d.Xte.length },
    warnings: d.warnings,
    history: est.raw.history?.slice?.(-300) ?? null,
    bestEpoch: est.raw.bestEpoch ?? null,
    trainMillis: Date.now() - t0,
    bundle,
    registryInfo: {
      metrics: {
        ...evaluation.metrics,
        ...(cv
          ? Object.fromEntries(Object.entries(cv.summary).map(([m, s]) => [`cv_${m}`, s.mean]))
          : {}),
      },
      params: est.params,
      algorithm,
      datasetId: spec.datasetId,
      datasetFingerprint: dmeta.fingerprint,
    },
  };
}

// ---------------------------------------------------------------------------------------------
async function tuneTask(spec, ctx) {
  const seed = seedOf(spec);
  const frame = ctx.frame(spec.datasetId);
  const d = prepareSupervised(frame, { ...spec, seed });
  const algorithm = spec.algorithm;
  if (!ALGORITHMS[algorithm]) throw new DataError(`Unknown algorithm "${algorithm}"`);
  const budget = Math.min(80, Math.max(3, spec.budget || 20));
  ctx.progress(0.02, `Searching ${algorithm} (${spec.method || "tpe"}, up to ${budget} trials)`);
  let done = 0;
  const res = hyperSearch(asData(d), algorithm, {
    method: spec.method || "tpe",
    space: spec.space || null,
    grid: spec.grid || null,
    budget,
    metric: spec.metric || defaultMetric(d.task),
    k: Math.min(5, spec.k || 3),
    seed: `${seed}/search`,
    fixed: spec.fixed || {},
    shouldStop: ctx.cancelled,
    onTrial: (t, all) => {
      done++;
      ctx.progress(Math.min(0.9, done / budget), `Trial ${done}`);
      ctx.metric("trial_score", t.value, t.id);
      const best = all.reduce(
        (b, x) =>
          isHigherBetter(spec.metric || defaultMetric(d.task))
            ? Math.max(b, x.value)
            : Math.min(b, x.value),
        isHigherBetter(spec.metric || defaultMetric(d.task)) ? -Infinity : Infinity,
      );
      ctx.metric("best_so_far", best, t.id);
      ctx.event("trial", {
        id: t.id,
        params: t.params,
        value: t.value,
        std: t.std,
        fitMs: t.fitMs,
      });
    },
  });
  if (!res.best)
    throw new DataError("No trial completed successfully; check the search space and the data.");
  const out = {
    search: {
      method: res.method,
      metric: res.metric,
      best: res.best,
      trials: res.trials.slice(0, 40),
      paramImportance: res.paramImportance,
      completed: res.trials.length,
    },
  };
  if (spec.refit !== false && !ctx.cancelled()) {
    ctx.progress(
      0.92,
      "Refitting the best configuration on the full training split and testing it",
    );
    const refit = await trainTask(
      { ...spec, algorithm, params: { ...(spec.fixed || {}), ...res.best.params } },
      { ...ctx, progress: () => {}, metric: (k, v, s) => ctx.metric(`refit_${k}`, v, s) },
    );
    return { ...out, ...refit };
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
async function automlTask(spec, ctx) {
  const seed = seedOf(spec);
  const frame = ctx.frame(spec.datasetId);
  const dmeta = ctx.datasetMeta(spec.datasetId);
  const d = prepareSupervised(frame, { ...spec, seed });
  const budgetMs = Math.min(
    ctx.limits.jobTimeoutSec * 1000 * 0.7,
    (spec.budgetSeconds || 60) * 1000,
  );
  ctx.event("data", {
    train: d.Xtr.length,
    test: d.Xte.length,
    features: d.plan.featureNames.length,
    task: d.task,
    classes: d.plan.classes,
    warnings: d.warnings,
  });
  let candidates = 0;
  const res = autoFit(asData(d), {
    metric: spec.metric,
    budgetMs,
    algorithms: spec.algorithms || null,
    k: spec.k || 5,
    tune: spec.tune !== false,
    ensemble: spec.ensemble !== false,
    stack: !!spec.stack,
    seed: `${seed}/auto`,
    shouldStop: ctx.cancelled,
    onEvent: (e) => {
      ctx.event(`automl.${e.type}`, e);
      if (e.type === "candidate") {
        candidates++;
        ctx.metric("candidate_score", e.score, candidates);
      }
      ctx.progress(
        Math.min(0.95, e.elapsedMs / budgetMs),
        e.type === "candidate" ? `Evaluated ${e.label}` : e.type,
      );
    },
  });
  const model = res.model;
  const evaluation = evaluateModel(model, d, { seed });
  for (const [k, v] of Object.entries(evaluation.metrics)) ctx.metric(`test_${k}`, v, 0);
  const bundle = makeBundle(model, d, {
    evaluation,
    split: { train: d.Xtr.length, test: d.Xte.length },
  });
  const metric = res.metric;
  return {
    task: d.task,
    automl: {
      metric,
      baseline: res.baseline,
      leaderboard: res.leaderboard,
      ensemble: res.ensemble,
      selected: res.selected,
      notes: res.notes,
      elapsedMs: res.elapsedMs,
    },
    headline: { metric, value: evaluation.metrics[metric] },
    metrics: evaluation.metrics,
    evaluation,
    classes: d.plan.classes,
    features: d.plan.featureNames,
    warnings: d.warnings,
    bundle,
    registryInfo: {
      metrics: { ...evaluation.metrics, cv_best: res.leaderboard[0].score },
      params: { selected: res.selected, metric },
      algorithm: model instanceof EnsembleModel ? "ensemble" : model.algorithm,
      datasetId: spec.datasetId,
      datasetFingerprint: dmeta.fingerprint,
    },
  };
}

// ---------------------------------------------------------------------------------------------
async function cvTask(spec, ctx) {
  const seed = seedOf(spec);
  const frame = ctx.frame(spec.datasetId);
  const d = prepareSupervised(frame, { ...spec, seed });
  const data = asData(d);
  const algos = (
    spec.algorithms && spec.algorithms.length
      ? spec.algorithms
      : d.task === "classification"
        ? ["dummy", "logistic", "tree", "forest", "gbm"]
        : ["dummy", "ridge", "tree", "forest", "gbm"]
  ).slice(0, 10);
  const metric = spec.metric || defaultMetric(d.task);
  const rows = [];
  const results = new Map();
  for (let i = 0; i < algos.length; i++) {
    if (ctx.cancelled()) break;
    ctx.progress(i / algos.length, `Cross-validating ${algos[i]}`);
    const cv = crossValidate(data, algos[i], spec.params?.[algos[i]] || {}, {
      k: spec.k || 5,
      repeats: spec.repeats || 1,
      metrics: [metric],
      seed: `${seed}/${algos[i]}`,
      keepOof: false,
      shouldStop: ctx.cancelled,
    });
    results.set(algos[i], cv);
    const s = cv.summary[metric];
    rows.push({
      algorithm: algos[i],
      mean: s.mean,
      std: s.std,
      ci95: s.ci95,
      fitMs: cv.totalFitMs,
      folds: cv.folds.map((f) => f.scores[metric]),
    });
    ctx.metric(`cv_${metric}`, s.mean, i);
    ctx.event("cv.algorithm", { algorithm: algos[i], mean: s.mean, std: s.std });
  }
  const higher = isHigherBetter(metric);
  rows.sort((a, b) => (higher ? b.mean - a.mean : a.mean - b.mean));
  const best = rows[0];
  const comparisons = rows
    .slice(1)
    .filter((r) => results.get(r.algorithm).folds.length >= 3)
    .map((r) => {
      try {
        return {
          against: r.algorithm,
          ...compareCv(results.get(best.algorithm), results.get(r.algorithm), metric),
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return {
    task: d.task,
    metric,
    higherIsBetter: higher,
    leaderboard: rows.map((r, i) => ({ rank: i + 1, ...r })),
    best: best.algorithm,
    comparisons,
    note: "Folds share the same random seed across algorithms, so differences are paired. The corrected paired t-test accounts for overlapping training sets.",
  };
}

// ---------------------------------------------------------------------------------------------
async function explainTask(spec, ctx) {
  const { model, bundle, meta } = ctx.model(spec.model.name, spec.model);
  const plan = bundle.plan;
  const frame = ctx.frame(spec.datasetId);
  const seed = seedOf(spec);
  const rows = Math.min(frame.nrows, spec.rows || 300);
  const idx =
    frame.nrows > rows ? new Rng(seed).sample(frame.nrows, rows).sort((a, b) => a - b) : null;
  const sub = idx ? frame.take(idx) : frame;
  const X = applyPlanToFrame(plan, sub);
  const names = plan.featureNames;
  const classIdx = spec.classIndex ?? (plan.classes?.length === 2 ? 1 : 0);
  const f = predictorFor(model, plan.task, classIdx);
  const methods = spec.methods && spec.methods.length ? spec.methods : ["permutation", "shap"];
  const out = {
    model: { name: spec.model.name, version: meta.version },
    rows: X.length,
    classIndex: classIdx,
    className: plan.classes?.[classIdx] ?? null,
    methods: {},
  };
  let y = null;
  if (plan.target && sub.has(plan.target)) {
    const tv = sub.col(plan.target).values;
    if (plan.task === "classification") {
      const known = new Set(plan.classes);
      if (tv.every((v) => v !== null && known.has(String(v))))
        y = encodeLabels(plan, tv.map(String));
    } else if (tv.every((v) => v !== null)) y = Float64Array.from(tv);
  }
  let step = 0;
  for (const m of methods) {
    if (ctx.cancelled()) break;
    ctx.progress(step / methods.length, `Computing ${m}`);
    if (m === "permutation") {
      if (!y) {
        out.methods.permutation = {
          error: `The dataset needs the target column "${plan.target}" with known values for permutation importance.`,
        };
      } else
        out.methods.permutation = permutationImportance(
          model,
          { X, y, task: plan.task, labels: plan.classes ? plan.classes.map((_, k) => k) : null },
          {
            metric: spec.metric,
            repeats: 4,
            featureNames: names,
            seed,
            onFeature: (p) =>
              ctx.progress((step + p.done / p.of) / methods.length, "Permuting features"),
          },
        );
    } else if (m === "shap") {
      out.methods.shap = globalShap(f, X, {
        rows: Math.min(60, X.length),
        samples: 40,
        featureNames: names,
        seed,
        onRow: (p) => ctx.progress((step + p.done / p.of) / methods.length, "Shapley sampling"),
      });
      delete out.methods.shap.perRow;
    } else if (m === "pdp") {
      const feats =
        spec.features && spec.features.length
          ? spec.features
          : topImportance(names, bundle.explain?.importance?.map((e) => e.importance) || null, 0)
                .length
            ? []
            : [];
      const chosen =
        spec.features && spec.features.length
          ? spec.features.map((n) => names.indexOf(n)).filter((j) => j >= 0)
          : (bundle.explain?.importance || [])
              .slice(0, 4)
              .map((e) => names.indexOf(e.feature))
              .filter((j) => j >= 0);
      void feats;
      out.methods.pdp = chosen.map((j) => ({
        name: names[j],
        ...partialDependence(f, X, j, { points: 18, seed }),
      }));
      if (spec.pair && spec.pair.length === 2) {
        const [a, b] = spec.pair.map((n) => names.indexOf(n));
        if (a >= 0 && b >= 0)
          out.methods.pdp2d = {
            names: spec.pair,
            ...partialDependence2D(f, X, a, b, { seed }),
            h: interactionH(f, X, a, b, { seed }),
          };
      }
    } else if (m === "local") {
      const i = Math.min(X.length - 1, Math.max(0, spec.row ?? 0));
      const bg = X.length > 100 ? new Rng(seed).sample(X.length, 100).map((k) => X[k]) : X;
      out.methods.local = {
        row: i,
        record: sub.records(1, i)[0],
        shap: shapleyValues(f, X[i], bg, { samples: 150, seed }),
        lime: limeExplain(f, X[i], X, { featureNames: names, seed }),
      };
      out.methods.local.shap.top = out.methods.local.shap.values
        .map((v, j) => ({ feature: names[j], contribution: v, value: X[i][j] }))
        .sort((p, q) => Math.abs(q.contribution) - Math.abs(p.contribution))
        .slice(0, 10);
    } else if (m === "counterfactual") {
      const i = Math.min(X.length - 1, Math.max(0, spec.row ?? 0));
      out.methods.counterfactual = counterfactual(f, X[i], X, {
        threshold: spec.threshold ?? 0.5,
        direction: spec.direction || "above",
        featureNames: names,
        maxChanges: spec.maxChanges || 3,
        immutable: (spec.immutable || []).map((n) => names.indexOf(n)).filter((j) => j >= 0),
        seed,
      });
    } else if (m === "surrogate") {
      out.methods.surrogate = surrogateTree(
        model,
        { X, task: plan.task, nClasses: plan.classes?.length || 0 },
        { maxDepth: spec.depth || 3, featureNames: names, classes: plan.classes },
      );
    } else out.methods[m] = { error: `Unknown method "${m}"` };
    step++;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
async function driftTask(spec, ctx) {
  const ref = ctx.frame(spec.referenceDatasetId);
  const cur = ctx.frame(spec.currentDatasetId);
  const shared = ref.columns
    .filter(
      (c) =>
        cur.has(c.name) &&
        (!spec.columns || spec.columns.includes(c.name)) &&
        c.type !== "text" &&
        c.name !== spec.target,
    )
    .map((c) => ({
      name: c.name,
      type: c.type === "numeric" || c.type === "datetime" ? "numeric" : "categorical",
    }));
  if (!shared.length) throw new DataError("The two datasets share no comparable columns");
  ctx.progress(0.2, "Comparing column distributions");
  const refCols = {};
  const curCols = {};
  for (const c of shared) {
    refCols[c.name] = ref.col(c.name).values;
    curCols[c.name] = cur.col(c.name).values;
  }
  const columns = featureDrift(refCols, curCols, shared);
  ctx.progress(0.6, "Training a classifier to tell the datasets apart");
  let multivariate = null;
  try {
    const fit = fitPlan(ref.select(shared.map((c) => c.name)), {
      numeric: { scale: "standard" },
      categorical: { encode: "onehot", maxCategories: 12 },
    });
    const Xr = fit.X;
    const Xc = applyPlanToFrame(fit.plan, cur.select(shared.map((c) => c.name)));
    multivariate = domainClassifierDrift(Xr, Xc, {
      featureNames: fit.plan.featureNames,
      seed: seedOf(spec),
    });
  } catch (e) {
    multivariate = { error: e.message };
  }
  const verdict = columns.drifted
    ? "drifted"
    : columns.moderate || multivariate?.verdict === "moderate"
      ? "watch"
      : "stable";
  return {
    verdict,
    columns,
    multivariate,
    rows: { reference: ref.nrows, current: cur.nrows },
    guidance:
      verdict === "drifted"
        ? "Significant shift: re-validate the model on recent labelled data and consider retraining."
        : verdict === "watch"
          ? "Some features moved moderately; monitor performance on fresh labels."
          : "No meaningful distribution shift detected.",
  };
}

// ---------------------------------------------------------------------------------------------
async function fairnessTask(spec, ctx) {
  const { model, bundle, meta } = ctx.model(spec.model.name, spec.model);
  const plan = bundle.plan;
  if (plan.task !== "classification" || plan.classes.length !== 2)
    throw new DataError("The fairness audit currently supports binary classifiers.");
  const frame = ctx.frame(spec.datasetId);
  const sensitive = spec.sensitive || [];
  if (!sensitive.length || sensitive.length > 3)
    throw new DataError("Choose between 1 and 3 sensitive attribute columns");
  for (const s of sensitive) if (!frame.has(s)) throw new DataError(`Unknown column "${s}"`);
  const target = spec.target || plan.target;
  if (!target || !frame.has(target))
    throw new DataError("The dataset needs the target column to audit outcomes");
  const rowsOk = [];
  const tv = frame.col(target).values;
  for (let i = 0; i < frame.nrows; i++)
    if (tv[i] !== null && plan.classes.includes(String(tv[i]))) rowsOk.push(i);
  const sub = frame.take(rowsOk);
  const X = applyPlanToFrame(plan, sub);
  const y = encodeLabels(plan, sub.col(target).values.map(String));
  ctx.progress(0.3, "Scoring");
  let proba = model.predictProba(X).map((p) => p[1]);
  if (bundle.calibrator) {
    const { calibratorFromJSON } = await import("./explain.mjs");
    proba = calibratorFromJSON(bundle.calibrator).transform(proba);
  }
  const th = spec.threshold ?? bundle.threshold ?? 0.5;
  const pred = Int32Array.from(proba, (p) => (p >= th ? 1 : 0));
  const groups =
    sensitive.length === 1
      ? sub.col(sensitive[0]).values.map((v) => String(v ?? "∅"))
      : intersect(...sensitive.map((s) => sub.col(s).values.map((v) => String(v ?? "∅"))));
  const report = fairnessReport(y, pred, groups, {
    scores: proba,
    reference: spec.reference,
    seed: seedOf(spec),
  });
  ctx.progress(0.6, "Evaluating mitigations");
  const mitigation = {};
  mitigation.thresholds = thresholdOptimizer(proba, y, groups, {
    criterion: spec.criterion || "equal_opportunity",
  });
  mitigation.reweighing = (() => {
    const r = reweighing(groups, y);
    return {
      table: r.table,
      note: "Retrain with these sample weights (pass sampleWeight to a training job) to make group membership independent of the label in the training data.",
    };
  })();
  const after = applyThresholds(proba, groups, mitigation.thresholds.thresholds);
  mitigation.afterThresholds = fairnessReport(y, after, groups, {
    scores: proba,
    reference: spec.reference,
    seed: seedOf(spec),
  });
  return {
    model: { name: spec.model.name, version: meta.version },
    threshold: th,
    sensitive,
    rows: y.length,
    report,
    mitigation,
    positiveClass: plan.classes[1],
  };
}

// ---------------------------------------------------------------------------------------------
async function batchPredictTask(spec, ctx) {
  const { model, bundle, meta } = ctx.model(spec.model.name, spec.model);
  const plan = bundle.plan;
  const frame = ctx.frame(spec.datasetId);
  if (frame.nrows > 50000)
    throw new DataError("Batch prediction is limited to 50,000 rows per job");
  const missing = plan.columns.filter((c) => !frame.has(c.name)).map((c) => c.name);
  ctx.progress(0.2, "Transforming rows");
  const X = applyPlanToFrame(plan, frame);
  ctx.progress(0.5, "Scoring");
  const cols = [...frame.columns];
  if (plan.task === "classification") {
    let proba = model.predictProba(X);
    const th = spec.threshold ?? bundle.threshold ?? null;
    const labels = proba.map((p) =>
      plan.classes.length === 2 && th !== null ? (p[1] >= th ? 1 : 0) : argmax(p),
    );
    cols.push({
      name: "prediction",
      type: "categorical",
      values: labels.map((k) => plan.classes[k]),
    });
    cols.push({ name: "confidence", type: "numeric", values: proba.map((p, i) => p[labels[i]]) });
    if (plan.classes.length === 2)
      cols.push({ name: `p_${plan.classes[1]}`, type: "numeric", values: proba.map((p) => p[1]) });
  } else {
    const v = Array.from(model.predictValues(X));
    cols.push({ name: "prediction", type: "numeric", values: v });
    if (bundle.conformal) {
      cols.push({ name: "lower", type: "numeric", values: v.map((x) => x - bundle.conformal.q) });
      cols.push({ name: "upper", type: "numeric", values: v.map((x) => x + bundle.conformal.q) });
    }
  }
  const out = new Frame(
    cols.filter(
      (c, i, arr) => arr.findIndex((q) => q.name === c.name) === i || i === arr.length - 1,
    ),
  );
  return {
    rows: out.nrows,
    model: { name: spec.model.name, version: meta.version },
    missingInputs: missing,
    producedDataset: {
      name: spec.outputName || `${spec.model.name} predictions`,
      frame: out.toJSON(),
    },
  };
}

export const CORE_TASKS = {
  profile: {
    run: profileTask,
    description:
      "Profile a dataset: distributions, missingness, correlations, leakage and quality warnings.",
  },
  train: {
    run: trainTask,
    description:
      "Train and evaluate one model with a leak-free split; optional CV, calibration, thresholds, conformal intervals, importances.",
  },
  tune: {
    run: tuneTask,
    description:
      "Hyper-parameter search (grid, random, TPE, successive halving) with live trials; refits the best configuration.",
  },
  automl: {
    run: automlTask,
    description: "AutoML under a time budget: leaderboard, tuning and a greedy ensemble.",
  },
  cv: {
    run: cvTask,
    description: "Compare algorithms with repeated cross-validation and corrected paired tests.",
  },
  explain: {
    run: explainTask,
    description:
      "Explain a registered model: permutation, Shapley, PDP/ICE, LIME, counterfactuals, surrogate tree.",
  },
  drift: {
    run: driftTask,
    description: "Compare two datasets for distribution drift (per feature and multivariate).",
  },
  fairness: {
    run: fairnessTask,
    description: "Audit a binary classifier across groups and evaluate mitigations.",
  },
  batch_predict: {
    run: batchPredictTask,
    description:
      "Score a dataset with a registered model and store the predictions as a new dataset.",
  },
};

export {
  loadEstimator,
  loadServable,
  transformRecords,
  learningCurve,
  permutationTest,
  metricsFor,
  mean,
  round,
};
