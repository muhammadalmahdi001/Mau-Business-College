// Model validation: repeated / stratified / grouped / time-series cross-validation with out-of-fold predictions,
// hyper-parameter search (grid, random, successive halving, tree-structured Parzen estimator), learning and
// validation curves, a label-permutation significance test, the Nadeau-Bengio corrected paired t-test and McNemar.
import { Rng } from "./rng.mjs";
import { Estimator, searchSpace, sampleParams, ALGORITHMS } from "./models.mjs";
import { score, isHigherBetter, oriented, defaultMetric, metricsFor } from "./metrics.mjs";
import { kFold, stratifiedKFold, repeatedKFold, groupKFold, timeSeriesSplit } from "./dataset.mjs";
import { mean, std, quantile, argmax, round } from "./linalg.mjs";
import { tcdf, binomTwoSided, chi2sf } from "./special.mjs";
import { DataError } from "./dataset.mjs";

export const pickRows = (A, idx) => Array.from(idx, (i) => A[i]);

export function subsetData(data, idx) {
  return {
    ...data,
    X: pickRows(data.X, idx),
    y:
      data.task === "classification"
        ? Int32Array.from(idx, (i) => data.y[i])
        : Float64Array.from(idx, (i) => data.y[i]),
    sampleWeight: data.sampleWeight ? Float64Array.from(idx, (i) => data.sampleWeight[i]) : null,
    groups: data.groups ? pickRows(data.groups, idx) : null,
  };
}

export function scoreBundle(est, data, metrics) {
  const pred = est.evaluate(data.X, data.labels);
  const out = {};
  for (const m of metrics)
    out[m] = score(m, data.task === "classification" ? data.y : Array.from(data.y), pred);
  return { scores: out, pred };
}

export function makeFolds(data, { k = 5, repeats = 1, splitter = "auto", seed = "cv" } = {}) {
  const rng = new Rng(seed);
  const n = data.X.length;
  const kk = Math.min(k, n);
  if (splitter === "time") return timeSeriesSplit(n, kk);
  if (splitter === "group") {
    if (!data.groups) throw new DataError("Group cross-validation needs a groups column");
    return groupKFold(data.groups, kk);
  }
  const stratified =
    (splitter === "auto" || splitter === "stratified") && data.task === "classification";
  if (repeats > 1)
    return repeatedKFold(n, kk, repeats, { rng, labels: stratified ? Array.from(data.y) : null });
  return stratified ? stratifiedKFold(Array.from(data.y), kk, { rng }) : kFold(n, kk, { rng });
}

export function crossValidate(
  data,
  algorithm,
  params = {},
  {
    k = 5,
    repeats = 1,
    metrics = null,
    splitter = "auto",
    seed = "cv",
    trainScores = false,
    keepOof = true,
    onFold = null,
    shouldStop = null,
  } = {},
) {
  const ms = metrics && metrics.length ? metrics : [defaultMetric(data.task)];
  for (const m of ms)
    if (!metricsFor(data.task).includes(m))
      throw new DataError(
        `Metric "${m}" does not apply to ${data.task}; choose from ${metricsFor(data.task).join(", ")}`,
      );
  const folds = makeFolds(data, { k, repeats, splitter, seed });
  const results = [];
  const n = data.X.length;
  const oofProba = data.task === "classification" && keepOof ? new Array(n).fill(null) : null;
  const oofValue = data.task === "regression" && keepOof ? new Float64Array(n) : null;
  const oofCount = keepOof ? new Int32Array(n) : null;
  for (const f of folds) {
    if (shouldStop?.()) break;
    const train = subsetData(data, f.train);
    const test = subsetData(data, f.test);
    const t0 = Date.now();
    const est = new Estimator(
      algorithm,
      data.task,
      params,
      `${seed}/f${f.fold}${f.repeat ?? ""}`,
    ).fit(train.X, train.y, {
      nClasses: data.nClasses,
      sampleWeight: train.sampleWeight,
      shouldStop,
    });
    const fitMs = Date.now() - t0;
    const { scores, pred } = scoreBundle(est, test, ms);
    const row = {
      fold: f.fold,
      repeat: f.repeat ?? 0,
      nTrain: f.train.length,
      nTest: f.test.length,
      fitMs,
      scores,
    };
    if (trainScores) row.trainScores = scoreBundle(est, train, ms).scores;
    results.push(row);
    if (keepOof) {
      f.test.forEach((idx, i) => {
        oofCount[idx]++;
        if (oofProba && pred.proba) {
          oofProba[idx] = oofProba[idx]
            ? oofProba[idx].map((v, c) => v + pred.proba[i][c])
            : Float64Array.from(pred.proba[i]);
        }
        if (oofValue) oofValue[idx] += pred.value[i];
      });
    }
    onFold?.(row);
  }
  const summary = {};
  for (const m of ms) {
    const vals = results.map((r) => r.scores[m]).filter(Number.isFinite);
    const mu = mean(vals);
    const sd = vals.length > 1 ? std(vals) : 0;
    summary[m] = {
      mean: mu,
      std: sd,
      min: Math.min(...vals),
      max: Math.max(...vals),
      ci95:
        vals.length > 1
          ? [mu - (1.96 * sd) / Math.sqrt(vals.length), mu + (1.96 * sd) / Math.sqrt(vals.length)]
          : [mu, mu],
      n: vals.length,
    };
    if (trainScores)
      summary[m].trainMean = mean(results.map((r) => r.trainScores[m]).filter(Number.isFinite));
  }
  let oof = null;
  if (keepOof) {
    if (oofProba)
      oof = {
        proba: oofProba.map((p, i) => (p && oofCount[i] ? p.map((v) => v / oofCount[i]) : null)),
      };
    else oof = { value: Array.from(oofValue, (v, i) => (oofCount[i] ? v / oofCount[i] : NaN)) };
  }
  return {
    algorithm,
    params,
    metrics: ms,
    folds: results,
    summary,
    primary: ms[0],
    oof,
    totalFitMs: results.reduce((s, r) => s + r.fitMs, 0),
  };
}

// Score of an OOF prediction set on a metric (rows never held out are skipped).
export function scoreOof(data, oof, metric) {
  const rows = [];
  if (data.task === "classification") {
    oof.proba.forEach((p, i) => {
      if (p) rows.push(i);
    });
  } else
    oof.value.forEach((v, i) => {
      if (Number.isFinite(v)) rows.push(i);
    });
  const y =
    data.task === "classification" ? rows.map((i) => data.y[i]) : rows.map((i) => data.y[i]);
  if (data.task === "classification") {
    const proba = rows.map((i) => oof.proba[i]);
    return score(metric, y, {
      label: Int32Array.from(proba, (p) => argmax(p)),
      proba,
      labels: Array.from({ length: data.nClasses }, (_, c) => c),
    });
  }
  return score(metric, y, { value: rows.map((i) => oof.value[i]) });
}

// ---------------------------------------------------------------------------------------------
// Hyper-parameter search
// ---------------------------------------------------------------------------------------------
function expandGrid(grid) {
  const keys = Object.keys(grid);
  let combos = [{}];
  for (const k of keys) combos = combos.flatMap((c) => grid[k].map((v) => ({ ...c, [k]: v })));
  return combos;
}

// Tree-structured Parzen estimator: model good and bad trials with kernel densities and pick the candidate maximising l/g.
function tpeSuggest(space, trials, rng, metricHigher, { gamma = 0.25, candidates = 24 } = {}) {
  const sorted = [...trials].sort((a, b) => (metricHigher ? b.value - a.value : a.value - b.value));
  const nGood = Math.max(2, Math.ceil(gamma * sorted.length));
  const good = sorted.slice(0, nGood);
  const bad = sorted.slice(nGood);
  const toUnit = (s, v) =>
    s.log
      ? (Math.log(v) - Math.log(s.min)) / (Math.log(s.max) - Math.log(s.min))
      : (v - s.min) / (s.max - s.min);
  const fromUnit = (s, u) => {
    const t = Math.min(1, Math.max(0, u));
    const v = s.log
      ? Math.exp(Math.log(s.min) + t * (Math.log(s.max) - Math.log(s.min)))
      : s.min + t * (s.max - s.min);
    return s.type === "int" ? Math.max(s.min, Math.min(s.max, Math.round(v))) : v;
  };
  const kde = (points, x, bw) =>
    points.reduce((s, p) => s + Math.exp(-0.5 * ((x - p) / bw) ** 2), 0) /
      (points.length * bw * Math.sqrt(2 * Math.PI)) +
    1e-9;
  const bandwidth = (points) => Math.max(0.05, 1.06 * (std(points) || 0.2) * points.length ** -0.2);
  let best = null;
  for (let c = 0; c < candidates; c++) {
    const cand = {};
    let logRatio = 0;
    for (const [k, s] of Object.entries(space)) {
      if (s.type === "enum") {
        const count = (arr, v) =>
          (arr.filter((t) => t.params[k] === v).length + 1) / (arr.length + s.choices.length);
        const weights = s.choices.map((v) => count(good, v));
        const v = s.choices[rng.weighted(weights)];
        cand[k] = v;
        logRatio += Math.log(count(good, v)) - Math.log(count(bad, v));
      } else {
        const gu = good.map((t) => toUnit(s, t.params[k]));
        const bu = bad.length ? bad.map((t) => toUnit(s, t.params[k])) : [0.5];
        const bwg = bandwidth(gu);
        const center = gu[rng.int(0, gu.length - 1)];
        const u = Math.min(1, Math.max(0, rng.norm(center, bwg)));
        cand[k] = fromUnit(s, u);
        logRatio += Math.log(kde(gu, u, bwg)) - Math.log(kde(bu, u, bandwidth(bu)));
      }
    }
    if (!best || logRatio > best.logRatio) best = { cand, logRatio };
  }
  return best.cand;
}

export function hyperSearch(
  data,
  algorithm,
  {
    method = "random",
    space = null,
    grid = null,
    budget = 20,
    metric = null,
    k = 3,
    seed = "search",
    fixed = {},
    onTrial = null,
    shouldStop = null,
    eta = 3,
  } = {},
) {
  if (!ALGORITHMS[algorithm]) throw new DataError(`Unknown algorithm "${algorithm}"`);
  const m = metric || defaultMetric(data.task);
  const higher = isHigherBetter(m);
  const sp = space || searchSpace(algorithm, data.X.length);
  const rng = new Rng(seed);
  const trials = [];
  const evalTrial = (params, fraction = 1, tag = {}) => {
    const sub =
      fraction < 1
        ? subsetData(
            data,
            Array.from(
              rng
                .fork(`frac${trials.length}`)
                .sample(data.X.length, Math.max(k * 4, Math.floor(data.X.length * fraction))),
            ),
          )
        : data;
    const full = { ...fixed, ...params };
    let cv;
    try {
      cv = crossValidate(sub, algorithm, full, {
        k,
        metrics: [m],
        seed: `${seed}/t${trials.length}`,
        keepOof: false,
        shouldStop,
      });
    } catch (err) {
      return { params, value: higher ? -Infinity : Infinity, error: err.message, ...tag };
    }
    const t = {
      id: trials.length,
      params,
      value: cv.summary[m].mean,
      std: cv.summary[m].std,
      fitMs: cv.totalFitMs,
      fraction,
      ...tag,
    };
    trials.push(t);
    onTrial?.(t, trials);
    return t;
  };
  if (method === "grid") {
    if (!grid) throw new DataError('Grid search needs a "grid" of value lists');
    const combos = expandGrid(grid);
    if (combos.length > 400)
      throw new DataError(
        `The grid has ${combos.length} combinations; the limit is 400. Use random search or narrow the grid.`,
      );
    for (const c of combos) {
      if (shouldStop?.()) break;
      evalTrial(c);
    }
  } else if (method === "random") {
    for (let i = 0; i < budget; i++) {
      if (shouldStop?.()) break;
      evalTrial(sampleParams(sp, rng));
    }
  } else if (method === "tpe") {
    const startup = Math.max(5, Math.floor(budget / 4));
    for (let i = 0; i < budget; i++) {
      if (shouldStop?.()) break;
      evalTrial(
        i < startup || trials.length < startup
          ? sampleParams(sp, rng)
          : tpeSuggest(sp, trials, rng, higher),
      );
    }
  } else if (method === "halving") {
    let pool = Array.from({ length: Math.max(eta, budget) }, () => sampleParams(sp, rng));
    let fraction = Math.max(0.1, eta ** -Math.ceil(Math.log(pool.length) / Math.log(eta)));
    while (pool.length >= 1 && !shouldStop?.()) {
      const scored = pool
        .map((p) =>
          evalTrial(p, Math.min(1, fraction), {
            rung: Math.round(Math.log(fraction) / Math.log(1 / eta)),
          }),
        )
        .filter((t) => Number.isFinite(t.value));
      scored.sort((a, b) => (higher ? b.value - a.value : a.value - b.value));
      if (fraction >= 1 || scored.length <= 1) break;
      pool = scored.slice(0, Math.max(1, Math.floor(scored.length / eta))).map((t) => t.params);
      fraction = Math.min(1, fraction * eta);
    }
  } else throw new DataError("method must be grid, random, tpe or halving");
  const valid = trials.filter((t) => Number.isFinite(t.value));
  const full =
    method === "halving"
      ? valid.filter((t) => t.fraction === Math.max(...valid.map((v) => v.fraction)))
      : valid;
  const ranked = [...(full.length ? full : valid)].sort((a, b) =>
    higher ? b.value - a.value : a.value - b.value,
  );
  return {
    method,
    metric: m,
    higherIsBetter: higher,
    best: ranked[0] || null,
    trials: [...valid].sort((a, b) => (higher ? b.value - a.value : a.value - b.value)),
    paramImportance: paramImportance(valid, sp, higher),
  };
}

// How strongly each parameter explains the score: rank-correlation (numeric) or between-group variance share (enum).
export function paramImportance(trials, space, higher = true) {
  if (trials.length < 6) return [];
  const y = trials.map((t) => (higher ? t.value : -t.value));
  const my = mean(y);
  const total = y.reduce((s, v) => s + (v - my) ** 2, 0) || 1;
  return Object.entries(space)
    .map(([k, s]) => {
      if (s.type === "enum") {
        const groups = new Map();
        trials.forEach((t, i) => {
          const g = groups.get(t.params[k]) || [];
          g.push(y[i]);
          groups.set(t.params[k], g);
        });
        let between = 0;
        for (const g of groups.values()) between += g.length * (mean(g) - my) ** 2;
        return { param: k, importance: between / total };
      }
      const x = trials.map((t) => (s.log ? Math.log(t.params[k]) : t.params[k]));
      const mx = mean(x);
      let sxy = 0;
      let sxx = 0;
      x.forEach((v, i) => {
        sxy += (v - mx) * (y[i] - my);
        sxx += (v - mx) ** 2;
      });
      const r = sxx ? sxy / Math.sqrt(sxx * total) : 0;
      return {
        param: k,
        importance: r * r,
        direction: r >= 0 ? "higher is better" : "lower is better",
      };
    })
    .sort((a, b) => b.importance - a.importance);
}

// ---------------------------------------------------------------------------------------------
// Curves
// ---------------------------------------------------------------------------------------------
export function learningCurve(
  data,
  algorithm,
  params,
  { fractions = [0.1, 0.25, 0.5, 0.75, 1], k = 5, metric = null, seed = "lc", onPoint = null } = {},
) {
  const m = metric || defaultMetric(data.task);
  const folds = makeFolds(data, { k, seed });
  const points = [];
  for (const frac of fractions) {
    const tr = [];
    const va = [];
    for (const f of folds) {
      const rng = new Rng(`${seed}/${frac}/${f.fold}`);
      const take = Math.max(Math.min(f.train.length, 8), Math.floor(f.train.length * frac));
      const idx = rng.sample(f.train.length, take).map((i) => f.train[i]);
      try {
        const train = subsetData(data, idx);
        if (data.task === "classification" && new Set(train.y).size < 2) continue;
        const est = new Estimator(algorithm, data.task, params, `${seed}/e`).fit(train.X, train.y, {
          nClasses: data.nClasses,
          sampleWeight: train.sampleWeight,
        });
        tr.push(scoreBundle(est, train, [m]).scores[m]);
        va.push(scoreBundle(est, subsetData(data, f.test), [m]).scores[m]);
      } catch {
        /* a tiny sub-sample can be unfittable; skip */
      }
    }
    if (!tr.length) continue;
    const p = {
      fraction: frac,
      nTrain: Math.floor(folds[0].train.length * frac),
      train: mean(tr),
      validation: mean(va),
      trainStd: std(tr),
      validationStd: std(va),
    };
    points.push(p);
    onPoint?.(p);
  }
  const last = points.at(-1);
  const higher = isHigherBetter(m);
  const scale = Math.abs(last?.train || 0) || 1e-9;
  const gap = last ? (higher ? last.train - last.validation : last.validation - last.train) : 0;
  const slope =
    points.length >= 2
      ? (higher ? 1 : -1) * (points.at(-1).validation - points.at(-2).validation)
      : 0;
  const diagnosis = !last
    ? "not enough data"
    : gap > 0.06 * scale
      ? "high variance (over-fitting): the model does much better on rows it has seen. More data, stronger regularisation or a simpler model should help."
      : slope > 0.01 * scale
        ? "still improving: more training data should help"
        : "converged: the model has extracted what these features offer; richer features or a more flexible model are needed to improve";
  return { metric: m, points, diagnosis };
}

export function validationCurve(
  data,
  algorithm,
  params,
  param,
  values,
  { k = 5, metric = null, seed = "vc" } = {},
) {
  const m = metric || defaultMetric(data.task);
  return {
    metric: m,
    param,
    points: values.map((v) => {
      const cv = crossValidate(
        data,
        algorithm,
        { ...params, [param]: v },
        { k, metrics: [m], seed, trainScores: true, keepOof: false },
      );
      return {
        value: v,
        train: cv.summary[m].trainMean,
        validation: cv.summary[m].mean,
        validationStd: cv.summary[m].std,
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------------
// Statistical comparison
// ---------------------------------------------------------------------------------------------
// Is the CV score better than what shuffled labels would reach? Returns an empirical p-value.
export function permutationTest(
  data,
  algorithm,
  params,
  { metric = null, permutations = 30, k = 3, seed = "perm", shouldStop = null } = {},
) {
  const m = metric || defaultMetric(data.task);
  const actual = crossValidate(data, algorithm, params, { k, metrics: [m], seed, keepOof: false })
    .summary[m].mean;
  const rng = new Rng(`${seed}/shuffle`);
  const nulls = [];
  for (let i = 0; i < permutations; i++) {
    if (shouldStop?.()) break;
    const perm = rng.permutation(data.X.length);
    const y =
      data.task === "classification"
        ? Int32Array.from(perm, (j) => data.y[j])
        : Float64Array.from(perm, (j) => data.y[j]);
    nulls.push(
      crossValidate({ ...data, y }, algorithm, params, {
        k,
        metrics: [m],
        seed: `${seed}/p${i}`,
        keepOof: false,
      }).summary[m].mean,
    );
  }
  const extreme = nulls.filter((v) => (isHigherBetter(m) ? v >= actual : v <= actual)).length;
  return {
    metric: m,
    actual,
    nullMean: mean(nulls),
    nullStd: std(nulls),
    nullQuantile95: quantile(nulls, isHigherBetter(m) ? 0.95 : 0.05),
    pValue: (extreme + 1) / (nulls.length + 1),
    permutations: nulls.length,
  };
}

// Nadeau & Bengio corrected resampled t-test on paired per-fold scores.
export function correctedPairedTTest(scoresA, scoresB, nTrain, nTest) {
  const d = scoresA.map((a, i) => a - scoresB[i]);
  const n = d.length;
  if (n < 3) throw new DataError("Need at least 3 paired folds");
  const mu = mean(d);
  const v = std(d) ** 2;
  const t = mu / Math.sqrt((1 / n + nTest / nTrain) * (v || 1e-300));
  const df = n - 1;
  return { meanDifference: mu, t, df, p: 2 * (1 - tcdf(Math.abs(t), df)) };
}

export function compareCv(a, b, metric) {
  const m = metric || a.primary;
  const sa = a.folds.map((f) => f.scores[m]);
  const sb = b.folds.map((f) => f.scores[m]);
  const test = correctedPairedTTest(sa, sb, a.folds[0].nTrain, a.folds[0].nTest);
  const winner =
    test.p < 0.05
      ? test.meanDifference > 0 === isHigherBetter(m)
        ? "A"
        : "B"
      : "no significant difference";
  return { metric: m, ...test, winner };
}

// McNemar's test on paired correct/incorrect outcomes of two classifiers (exact for small discordant counts).
export function mcnemar(yTrue, predA, predB) {
  let b = 0;
  let c = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const a = predA[i] === yTrue[i];
    const bb = predB[i] === yTrue[i];
    if (a && !bb) b++;
    else if (!a && bb) c++;
  }
  const n = b + c;
  const p =
    n === 0
      ? 1
      : n < 25
        ? binomTwoSided(Math.min(b, c), n, 0.5)
        : chi2sf((Math.abs(b - c) - 1) ** 2 / n, 1);
  return { onlyAcorrect: b, onlyBcorrect: c, p, exact: n < 25 };
}

export { round };
