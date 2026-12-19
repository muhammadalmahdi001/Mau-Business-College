// The analysis layer: does it give correct, calibrated answers on problems whose truth we planted?
import { test } from "node:test";
import assert from "node:assert/strict";
import { Rng } from "../rng.mjs";
import { generate } from "../synth.mjs";
import { fitPlan, applyPlanToFrame } from "../preprocess.mjs";
import { Estimator } from "../models.mjs";
import {
  crossValidate,
  hyperSearch,
  learningCurve,
  permutationTest,
  correctedPairedTTest,
  compareCv,
  mcnemar,
  validationCurve,
  scoreOof,
} from "../validation.mjs";
import { autoFit, EnsembleModel, loadServable, caruanaSelect } from "../automl.mjs";
import * as X from "../explain.mjs";
import {
  fairnessReport,
  reweighing,
  thresholdOptimizer,
  applyThresholds,
  intersect,
} from "../fairness.mjs";
import * as D from "../drift.mjs";
import * as TS from "../timeseries.mjs";
import * as NLP from "../nlp.mjs";
import * as RL from "../rl.mjs";
import { LanguageModel } from "../lm.mjs";
import { accuracy, aucRoc } from "../metrics.mjs";
import { trainTestSplit, DataError } from "../dataset.mjs";
import { mean, std } from "../linalg.mjs";

const close = (a, b, tol, msg = "") =>
  assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}±${tol}, got ${a}`);

function dataset(kind, params, target = null) {
  const g = generate(kind, params);
  const fit = fitPlan(g.frame, {
    target: target || g.target,
    task: g.task === "classification" ? "classification" : "regression",
  });
  return {
    X: fit.X,
    y: fit.y,
    task: fit.task,
    nClasses: fit.classes?.length || 0,
    labels: fit.classes ? fit.classes.map((_, k) => k) : null,
    plan: fit.plan,
    frame: g.frame,
  };
}

test("cross-validation: deterministic, leak-free folds and honest out-of-fold predictions", () => {
  const d = dataset("classification", { n: 300, seed: "cv" });
  const a = crossValidate(
    d,
    "logistic",
    {},
    { k: 5, metrics: ["accuracy", "roc_auc", "log_loss"], seed: "s" },
  );
  const b = crossValidate(
    d,
    "logistic",
    {},
    { k: 5, metrics: ["accuracy", "roc_auc", "log_loss"], seed: "s" },
  );
  assert.deepEqual(a.summary, b.summary, "same seed, same result");
  assert.equal(a.folds.length, 5);
  assert.equal(
    a.folds.reduce((s, f) => s + f.nTest, 0),
    300,
  );
  assert.ok(
    a.oof.proba.every((p) => p !== null),
    "every row is held out exactly once",
  );
  assert.ok(a.summary.accuracy.mean > 0.8 && a.summary.roc_auc.mean > 0.9);
  assert.ok(a.summary.accuracy.ci95[0] < a.summary.accuracy.mean);
  const oofAcc = scoreOof(d, a.oof, "accuracy");
  close(oofAcc, a.summary.accuracy.mean, 0.04, "OOF accuracy vs mean fold accuracy");
  const rep = crossValidate(
    d,
    "tree",
    { maxDepth: 3 },
    { k: 3, repeats: 2, metrics: ["f1_macro"], keepOof: false },
  );
  assert.equal(rep.folds.length, 6);
  const tr = crossValidate(
    d,
    "tree",
    { maxDepth: 20 },
    { k: 3, metrics: ["accuracy"], trainScores: true, keepOof: false },
  );
  assert.ok(
    tr.summary.accuracy.trainMean > tr.summary.accuracy.mean,
    "a deep tree over-fits: train > validation",
  );
  assert.throws(() => crossValidate(d, "logistic", {}, { metrics: ["rmse"] }), /does not apply/);
  const reg = dataset("friedman", { n: 200, seed: "cvr" });
  const r = crossValidate(reg, "ridge", {}, { k: 4, metrics: ["rmse", "r2"] });
  assert.ok(r.oof.value.every(Number.isFinite));
});

test("hyper-parameter search: all strategies find good settings and rank parameters", () => {
  const d = dataset("circles", { n: 300, noise: 0.08, seed: "hp" });
  const grid = hyperSearch(d, "knn", {
    method: "grid",
    grid: { k: [1, 5, 15, 60], weights: ["uniform", "distance"] },
    metric: "accuracy",
    k: 3,
    seed: "g",
  });
  assert.equal(grid.trials.length, 8);
  assert.ok(grid.best.value >= grid.trials.at(-1).value);
  assert.ok(grid.best.params.k < 60, "huge k over-smooths the rings");
  for (const method of ["random", "tpe", "halving"]) {
    const res = hyperSearch(d, "tree", {
      method,
      budget: method === "halving" ? 9 : 10,
      metric: "accuracy",
      k: 3,
      seed: method,
    });
    assert.ok(res.best && res.best.value > 0.85, `${method}: ${res.best?.value}`);
    assert.ok(res.trials.length >= 3);
  }
  const tpe = hyperSearch(d, "gbm", {
    method: "tpe",
    budget: 12,
    metric: "accuracy",
    k: 3,
    seed: "imp",
    fixed: { nEstimators: 25 },
  });
  assert.ok(
    tpe.paramImportance.length >= 2 &&
      tpe.paramImportance[0].importance >= tpe.paramImportance.at(-1).importance,
  );
  const stopped = hyperSearch(d, "tree", {
    method: "random",
    budget: 50,
    metric: "accuracy",
    k: 3,
    shouldStop: (() => {
      let n = 0;
      return () => ++n > 3;
    })(),
  });
  assert.ok(stopped.trials.length < 50, "cancellation stops the search");
  assert.throws(() => hyperSearch(d, "tree", { method: "grid" }), /grid/);
});

test("learning and validation curves diagnose bias and variance", () => {
  const d = dataset("classification", { n: 400, seed: "lc", flip: 0.1 });
  const lc = learningCurve(
    d,
    "tree",
    { maxDepth: 20 },
    { fractions: [0.2, 0.5, 1], k: 3, metric: "accuracy" },
  );
  assert.equal(lc.points.length, 3);
  const last = lc.points.at(-1);
  assert.ok(
    last.train > last.validation + 0.05,
    `deep tree: train/validation gap (${last.train} vs ${last.validation})`,
  );
  assert.match(lc.diagnosis, /variance|over-fit/i);
  const vc = validationCurve(d, "tree", {}, "maxDepth", [1, 3, 8, 20], {
    k: 3,
    metric: "accuracy",
  });
  assert.ok(vc.points[3].train > vc.points[0].train);
  assert.ok(
    vc.points[3].train - vc.points[3].validation > vc.points[0].train - vc.points[0].validation,
  );
});

test("significance tests: signal beats shuffled labels; paired tests separate real differences", () => {
  const d = dataset("classification", { n: 200, seed: "sig" });
  const pt = permutationTest(d, "logistic", {}, { metric: "accuracy", permutations: 20, k: 3 });
  assert.ok(pt.pValue < 0.1 && pt.actual > pt.nullQuantile95);
  const noise = { ...d, y: Int32Array.from(new Rng("n").permutation(200), (i) => d.y[i]) };
  const pn = permutationTest(noise, "logistic", {}, { metric: "accuracy", permutations: 20, k: 3 });
  assert.ok(pn.pValue > 0.1, `shuffled labels should not look significant (p=${pn.pValue})`);
  const strong = crossValidate(
    d,
    "forest",
    { nTrees: 20 },
    { k: 5, metrics: ["accuracy"], keepOof: false, seed: "p" },
  );
  const weak = crossValidate(
    d,
    "dummy",
    {},
    { k: 5, metrics: ["accuracy"], keepOof: false, seed: "p" },
  );
  const cmp = compareCv(strong, weak, "accuracy");
  assert.equal(cmp.winner, "A");
  assert.ok(cmp.p < 0.01);
  assert.equal(compareCv(strong, strong, "accuracy").winner, "no significant difference");
  const t = correctedPairedTTest(
    [0.9, 0.91, 0.89, 0.9, 0.92],
    [0.7, 0.72, 0.69, 0.71, 0.7],
    80,
    20,
  );
  assert.ok(t.p < 0.05 && t.meanDifference > 0.15);
  assert.throws(() => correctedPairedTTest([1, 2], [1, 2], 10, 10), /at least 3/);
  const m = mcnemar(
    [1, 1, 1, 1, 0, 0, 0, 0, 1, 1],
    [1, 1, 1, 1, 0, 0, 0, 0, 0, 0],
    [1, 1, 1, 1, 0, 0, 0, 0, 1, 1],
  );
  assert.equal(m.onlyBcorrect, 2);
  assert.ok(m.p > 0.1);
});

test(
  "AutoML builds a leaderboard, tunes leaders and returns a servable model",
  () => {
    const d = dataset("classification", { n: 320, seed: "auto", features: 8 });
    const events = [];
    const res = autoFit(d, {
      metric: "f1_macro",
      budgetMs: 40000,
      algorithms: ["logistic", "tree", "forest", "gnb"],
      k: 3,
      tuneTop: 1,
      seed: "a",
      onEvent: (e) => events.push(e.type),
    });
    assert.ok(res.leaderboard.length >= 4);
    assert.ok(res.leaderboard[0].score >= res.leaderboard.at(-1).score);
    assert.ok(res.leaderboard[0].score > res.baseline + 0.2);
    assert.ok(
      events.includes("baseline") && events.includes("candidate") && events.includes("final"),
    );
    const p = res.model.predictProba(d.X.slice(0, 5));
    p.forEach((row) =>
      close(
        row.reduce((s, v) => s + v, 0),
        1,
        1e-9,
      ),
    );
    const back = loadServable(JSON.parse(JSON.stringify(res.model.toJSON())));
    assert.deepEqual(
      Array.from(back.predictLabels(d.X.slice(0, 30))),
      Array.from(res.model.predictLabels(d.X.slice(0, 30))),
    );
    assert.throws(
      () =>
        autoFit(d, {
          algorithms: ["logistic", "tree"],
          k: 3,
          tune: false,
          ensemble: false,
          shouldStop: () => true,
        }),
      /cancelled/,
    );
  },
  { timeout: 120000 },
);

test("Caruana selection weights better members more and ensembles serialise", () => {
  const d = dataset("moons", { n: 250, noise: 0.2, seed: "ens" });
  const names = ["logistic", "knn", "tree"];
  const cvs = names.map((n) => crossValidate(d, n, {}, { k: 3, metrics: ["log_loss"], seed: "e" }));
  const sel = caruanaSelect(
    d,
    cvs.map((c) => c.oof),
    "log_loss",
  );
  close(
    sel.weights.reduce((s, v) => s + v, 0),
    1,
    1e-9,
  );
  const best = cvs.map((c) => c.summary.log_loss.mean);
  assert.ok(
    sel.score <= Math.min(...best) + 1e-9,
    "ensemble OOF loss is at least as good as the best single model",
  );
  const members = names.map((n, i) => ({
    label: n,
    weight: sel.weights[i],
    estimator: new Estimator(n, "classification", {}, "e").fit(d.X, d.y, { nClasses: 2 }),
  }));
  const ens = new EnsembleModel("classification", members, { nClasses: 2 });
  const re = EnsembleModel.fromJSON(JSON.parse(JSON.stringify(ens.toJSON())));
  assert.deepEqual(
    Array.from(re.predictLabels(d.X.slice(0, 20))),
    Array.from(ens.predictLabels(d.X.slice(0, 20))),
  );
});

test("explanations: importance finds the informative features; Shapley is additive; PDP has the right shape", () => {
  const g = generate("linear", { n: 500, features: 6, informative: 2, noise: 0.3, seed: "ex" });
  const fit = fitPlan(g.frame, { target: "y", task: "regression", numeric: { scale: "none" } });
  const est = new Estimator("gbm", "regression", { nEstimators: 120, maxDepth: 3 }, "x").fit(
    fit.X,
    fit.y,
  );
  const names = fit.featureNames;
  const perm = X.permutationImportance(
    est,
    { X: fit.X, y: fit.y, task: "regression" },
    { repeats: 4, featureNames: names, metric: "rmse" },
  );
  const top2 = perm.importances
    .slice(0, 2)
    .map((i) => i.feature)
    .sort();
  assert.deepEqual(top2, ["x1", "x2"]);
  assert.ok(perm.importances.at(-1).importance < perm.importances[0].importance / 10);
  const f = X.valueFn(est);
  const sh = X.shapleyValues(f, fit.X[0], fit.X.slice(0, 80), { samples: 200, seed: "s" });
  close(
    sh.baseValue + sh.values.reduce((s, v) => s + v, 0),
    sh.prediction,
    1e-9,
    "Shapley efficiency",
  );
  const tops = sh.values
    .map((v, j) => [Math.abs(v), j])
    .sort((a, b) => b[0] - a[0])
    .slice(0, 2)
    .map((x) => x[1])
    .sort();
  assert.deepEqual(tops, [0, 1]);
  const global = X.globalShap(f, fit.X, { rows: 20, samples: 30, featureNames: names });
  assert.deepEqual(
    global.ranking
      .slice(0, 2)
      .map((r) => r.feature)
      .sort(),
    ["x1", "x2"],
  );
  const pd = X.partialDependence(f, fit.X, 0, { points: 12 });
  assert.equal(pd.grid.length, 12);
  assert.ok(pd.effectRange > 2, "feature x1 has a large effect");
  const slope = (pd.pd.at(-1) - pd.pd[0]) / (pd.grid.at(-1) - pd.grid[0]);
  close(
    slope,
    new Estimator("linear", "regression").fit(fit.X, fit.y).raw.coef[0],
    0.8,
    "PDP slope tracks the true coefficient",
  );
  const idle = X.partialDependence(f, fit.X, 5, { points: 8 });
  assert.ok(idle.effectRange < pd.effectRange / 5);
  const lime = X.limeExplain(f, fit.X[3], fit.X, { featureNames: names, samples: 800 });
  assert.ok(["x1", "x2"].includes(lime.terms[0].feature));
  assert.ok(lime.localR2 > 0.5);
  const inter = dataset("xor", { n: 300, noise: 0.1, seed: "h" });
  const mlp = new Estimator("forest", "classification", { nTrees: 40 }, "h").fit(inter.X, inter.y, {
    nClasses: 2,
  });
  assert.ok(X.interactionH(X.probaFn(mlp, 1), inter.X, 0, 1) > 0.5, "XOR is purely an interaction");
});

test("counterfactuals flip a prediction minimally; surrogate trees explain a black box; calibration reduces ECE", () => {
  const d = dataset("credit", { n: 700, seed: "cf", missing: 0 });
  const est = new Estimator("logistic", "classification", {}, "c").fit(d.X, d.y, { nClasses: 2 });
  const f = X.probaFn(est, 1);
  const risky = d.X.findIndex((r) => f([r])[0] > 0.7);
  assert.ok(risky >= 0);
  const cf = X.counterfactual(f, d.X[risky], d.X, {
    threshold: 0.4,
    direction: "below",
    maxChanges: 3,
    featureNames: d.plan.featureNames,
  });
  assert.ok(cf.found, "a flip exists");
  assert.ok(cf.changes.length <= 3 && cf.prediction < 0.4);
  const locked = X.counterfactual(f, d.X[risky], d.X, {
    threshold: 0.4,
    direction: "below",
    immutable: [d.plan.featureNames.indexOf("debt_ratio")],
    featureNames: d.plan.featureNames,
  });
  assert.ok(!locked.changes.some((c) => c.feature === "debt_ratio"));
  const rf = new Estimator("forest", "classification", { nTrees: 30 }, "c").fit(d.X, d.y, {
    nClasses: 2,
  });
  const sur = X.surrogateTree(rf, d, {
    maxDepth: 3,
    featureNames: d.plan.featureNames,
    classes: d.plan.classes,
  });
  assert.ok(sur.fidelity > 0.78 && sur.leaves <= 8, `surrogate fidelity ${sur.fidelity}`);
  const s = trainTestSplit(d.X.length, { testSize: 0.5, rng: new Rng("cal") });
  const pick = (idx) => ({ X: idx.map((i) => d.X[i]), y: idx.map((i) => d.y[i]) });
  const tree = new Estimator(
    "tree",
    "classification",
    { maxDepth: 12, minSamplesLeaf: 1 },
    "c",
  ).fit(...[d.X.filter((_, i) => s.train.includes(i)), Int32Array.from(s.train, (i) => d.y[i])], {
    nClasses: 2,
  });
  const half = Math.floor(s.test.length / 2);
  const res = X.calibrateBinary(tree, pick(s.test.slice(0, half)), pick(s.test.slice(half)));
  assert.ok(res.results[res.best].ece <= res.results.none.ece + 1e-9);
  const iso = new X.IsotonicCalibrator().fit([0.1, 0.2, 0.3, 0.4, 0.5, 0.6], [0, 1, 0, 1, 1, 1]);
  const out = iso.transform([0.05, 0.3, 0.9]);
  assert.ok(out[0] <= out[1] && out[1] <= out[2], "isotonic output is monotone");
  const rv = X.calibratorFromJSON(JSON.parse(JSON.stringify(iso.toJSON())));
  assert.deepEqual(rv.transform([0.3]), iso.transform([0.3]));
});

test("fairness: a planted bias is detected, quantified and reduced by mitigation", () => {
  const g = generate("credit", { n: 4000, seed: "fair", bias: 1.6, missing: 0 });
  const fit = fitPlan(g.frame, { target: "default", task: "classification" });
  const est = new Estimator("forest", "classification", { nTrees: 30, maxDepth: 8 }, "f").fit(
    fit.X,
    fit.y,
    { nClasses: 2 },
  );
  const proba = est.predictProba(fit.X).map((p) => p[1]);
  const pred = Int32Array.from(proba, (p) => (p >= 0.3 ? 1 : 0));
  const groups = g.frame.col("gender").values;
  const rep = fairnessReport(Array.from(fit.y), Array.from(pred), groups, {
    scores: proba,
    reference: "male",
    bootstrap: 60,
  });
  const diff = rep.differences[0];
  assert.ok(
    diff.demographicParityDiff > 0.03,
    `female selection rate exceeds male by ${diff.demographicParityDiff}`,
  );
  assert.ok(
    rep.groups.find((x) => x.group === "female").baseRate >
      rep.groups.find((x) => x.group === "male").baseRate,
  );
  assert.ok(Array.isArray(rep.disparateImpactCI));
  const rw = reweighing(groups, Array.from(fit.y));
  const wsum = (g0, y0) =>
    groups.reduce((s, gg, i) => s + (gg === g0 && fit.y[i] === y0 ? rw.weights[i] : 0), 0);
  close(
    wsum("female", 1) / (wsum("female", 1) + wsum("female", 0)),
    wsum("male", 1) / (wsum("male", 1) + wsum("male", 0)),
    1e-9,
    "weighted base rates equalise",
  );
  const opt = thresholdOptimizer(proba, Array.from(fit.y), groups, {
    criterion: "demographic_parity",
    penalty: 3,
  });
  assert.ok(
    opt.disparityAfter < opt.disparityBefore,
    `parity gap ${opt.disparityBefore} -> ${opt.disparityAfter}`,
  );
  const after = applyThresholds(proba, groups, opt.thresholds);
  assert.equal(after.length, proba.length);
  const fair = fairnessReport(
    [0, 1, 0, 1, 0, 1, 0, 1],
    [0, 1, 0, 1, 0, 1, 0, 1],
    ["a", "a", "a", "a", "b", "b", "b", "b"],
  );
  close(fair.differences[0].demographicParityDiff, 0, 1e-12);
  assert.equal(fair.flags.filter((f) => f.code === "four_fifths_rule").length, 0);
  assert.throws(() => fairnessReport([0, 1], [0, 1], ["a", "a"]), /two groups/);
  assert.equal(intersect(["a", "b"], ["x", "y"]).join(), "a × x,b × y");
});

test("drift detection: stable data stays quiet, shifts are caught, streaming detectors fire", () => {
  const rng = new Rng("drift");
  const ref = Array.from({ length: 1500 }, () => rng.norm(0, 1));
  const same = Array.from({ length: 1500 }, () => rng.norm(0, 1));
  const shifted = Array.from({ length: 1500 }, () => rng.norm(0.8, 1.3));
  assert.ok(D.psiNumeric(ref, same).psi < 0.05);
  assert.ok(D.psiNumeric(ref, shifted).psi > 0.25);
  assert.ok(D.ksTest(ref, same).p > 0.01);
  assert.ok(D.ksTest(ref, shifted).p < 1e-6);
  close(
    D.wasserstein1(
      ref,
      shifted.map((v) => v),
    ),
    0.88,
    0.2,
  );
  assert.ok(D.welchT(ref, shifted).p < 1e-6);
  close(D.jensenShannon([1, 1], [1, 1]), 0, 1e-12);
  close(D.jensenShannon([1, 0], [0, 1]), 1, 1e-12);
  const res = D.featureDrift(
    { a: ref, c: ref.map((v) => (v > 0 ? "u" : "v")) },
    { a: shifted, c: shifted.map((v) => (v > 0 ? "u" : "v")) },
    [
      { name: "a", type: "numeric" },
      { name: "c", type: "categorical" },
    ],
  );
  assert.equal(res.features[0].verdict, "significant");
  const quiet = D.featureDrift({ a: ref }, { a: same }, [{ name: "a", type: "numeric" }]);
  assert.equal(quiet.drifted, 0);
  const mk = (n, m, sd) => Array.from({ length: n }, () => rng.norm(m, sd));
  const strong = mk(800, 1.5, 1.5);
  const bs = [mk(800, 0, 1), mk(800, 0, 1)];
  const rows = (a, b) => a.map((v, i) => Float64Array.of(v, b[i]));
  const dom = D.domainClassifierDrift(rows(ref.slice(0, 800), bs[0]), rows(strong, bs[1]), {
    featureNames: ["a", "b"],
  });
  assert.ok(dom.auc > 0.7 && dom.drivers[0].feature === "a", `shifted AUC ${dom.auc}`);
  assert.equal(dom.verdict === "none", false);
  const calm = D.domainClassifierDrift(
    rows(ref.slice(0, 800), bs[0]),
    rows(same.slice(0, 800), bs[1]),
  );
  assert.ok(calm.auc < 0.58 && calm.verdict === "none", `identical data AUC ${calm.auc}`);
  const ph = new D.PageHinkley({ threshold: 40, minInstances: 30 });
  let fired = -1;
  for (let i = 0; i < 400; i++) {
    const r = ph.update(i < 200 ? rng.norm(0, 1) : rng.norm(3, 1));
    if (r.drift && fired < 0) fired = i;
  }
  assert.ok(fired > 200 && fired < 260, `Page-Hinkley fired at ${fired}`);
  let falseAlarms = 0;
  let detected = 0;
  const delays = [];
  for (let seed = 0; seed < 40; seed++) {
    const r = new Rng(`ddm${seed}`);
    const ddm = new D.DDM();
    let first = -1;
    for (let i = 0; i < 700; i++) {
      const v = ddm.update(r.random() < (i < 350 ? 0.1 : 0.45) ? 1 : 0);
      if (v.drift && first < 0) first = i;
    }
    if (first >= 0 && first < 350) falseAlarms++;
    else if (first >= 350) {
      detected++;
      delays.push(first - 350);
    }
  }
  assert.ok(falseAlarms <= 4, `DDM false alarms before the change: ${falseAlarms}/40`);
  assert.ok(detected >= 34, `DDM detected the change in ${detected}/40 runs`);
  assert.ok(
    delays.sort((x, y) => x - y)[Math.floor(delays.length / 2)] < 80,
    "DDM reacts within ~80 steps",
  );
  const ad = new D.ADWIN({ delta: 0.002 });
  let cut = -1;
  for (let i = 0; i < 500; i++) {
    const r = ad.update(rng.norm(i < 250 ? 0 : 2, 1));
    if (r.drift && cut < 0) cut = i;
  }
  assert.ok(cut > 250 && cut < 330, `ADWIN cut at ${cut}`);
  const ew = new D.EWMAChart();
  let flagged = false;
  for (let i = 0; i < 200; i++) flagged ||= ew.update(rng.norm(i < 100 ? 0 : 2.5, 1)).drift;
  assert.ok(flagged);
});

test("time series: tests, decomposition, forecasts with calibrated intervals, anomalies and change points", () => {
  const g = generate("timeseries", {
    n: 480,
    period: 24,
    noise: 1,
    anomalies: 6,
    levelShift: true,
    seed: "ts",
  });
  const x = g.frame.col("value").values;
  const r = TS.acf(
    x.slice(0, 240).map((v, i) => Math.sin((2 * Math.PI * i) / 12)),
    24,
  );
  close(r[12], 1, 0.1, "acf peaks at the period");
  const p = TS.pacf(
    Array.from(
      { length: 600 },
      (
        (s = 0, rr = new Rng("ar")) =>
        () =>
          (s = 0.7 * s + rr.norm())
      )(),
    ),
    5,
  );
  close(p[1], 0.7, 0.08, "pacf(1) of an AR(1)");
  assert.ok(Math.abs(p[2]) < 0.12);
  assert.equal(TS.detectPeriod(x).period % 24, 0);
  assert.ok(
    TS.adfTest(
      Array.from(
        { length: 400 },
        (
          (s = 0, rr = new Rng("rw")) =>
          () =>
            (s += rr.norm())
        )(),
      ),
    ).stationary === false,
  );
  assert.ok(
    TS.adfTest(
      Array.from(
        { length: 400 },
        (
          (rr = new Rng("wn")) =>
          () =>
            rr.norm()
        )(),
      ),
    ).stationary,
  );
  const dc = TS.decompose(x, 24);
  assert.ok(dc.seasonalStrength > 0.8);
  assert.equal(dc.seasonalIndices.length, 24);
  close(mean(dc.seasonalIndices), 0, 1e-9);
  const train = x.slice(0, 456);
  const test = x.slice(456);
  const hw = new TS.HoltWinters({ period: 24, trend: "add", seasonal: "add" }).fit(train);
  const fc = hw.forecast(24, { level: 0.9, simulations: 300 });
  const mae = (pred) => mean(test.map((v, i) => Math.abs(v - pred[i])));
  assert.ok(
    mae(fc.mean) < mae(TS.FORECASTERS.naive(train, 24)),
    "Holt-Winters beats naive on a seasonal series",
  );
  assert.ok(fc.lower.every((l, i) => l < fc.mean[i] && fc.mean[i] < fc.upper[i]));
  const inside = test.filter((v, i) => v >= fc.lower[i] - 3 && v <= fc.upper[i] + 3).length / 24;
  assert.ok(inside > 0.8, `interval coverage ${inside}`);
  const ar = Array.from(
    { length: 800 },
    (
      (s1 = 0, s2 = 0, rr = new Rng("ar2")) =>
      () => {
        const v = 0.6 * s1 - 0.3 * s2 + rr.norm();
        s2 = s1;
        s1 = v;
        return v;
      }
    )(),
  );
  const m = new TS.ARIMA({ p: 2, d: 0, q: 0 }).fit(ar);
  close(m.phi[0], 0.6, 0.08);
  close(m.phi[1], -0.3, 0.08);
  const fa = m.forecast(10, { level: 0.95 });
  assert.ok(
    fa.se[9] > fa.se[0] && fa.se[9] < Math.sqrt(m.sigma2) * 2.5,
    "forecast uncertainty grows towards the unconditional spread",
  );
  const walk = Array.from(
    { length: 300 },
    (
      (s = 0, rr = new Rng("w2")) =>
      () =>
        (s += 0.5 + rr.norm())
    )(),
  );
  const auto = TS.autoArima(walk, { maxP: 2, maxQ: 1 });
  assert.equal(auto.order[1], 1, "a random walk with drift needs one difference");
  const fw = auto.model.forecast(5);
  assert.ok(fw.mean[4] > walk.at(-1), "drift is extrapolated");
  const bt = TS.backtest(x, "seasonal_naive", { horizon: 24, period: 24, initial: 240 });
  assert.ok(bt.nFolds >= 3 && Number.isFinite(bt.mase));
  const cmp = TS.compareForecasters(x, {
    methods: ["naive", "seasonal_naive", "holt_winters"],
    horizon: 24,
    period: 24,
    initial: 240,
  });
  assert.notEqual(cmp[0].method, "naive");
  const an = TS.detectAnomalies(x, { period: 24, threshold: 5 });
  const planted = g.frame
    .col("is_anomaly")
    .values.map((v, i) => (v === "1" ? i : -1))
    .filter((i) => i >= 0);
  const found = new Set(an.anomalies.map((a) => a.index));
  assert.ok(
    planted.filter((i) => found.has(i)).length >= 4,
    `found ${planted.filter((i) => found.has(i)).length} of ${planted.length} planted anomalies`,
  );
  const cp = TS.changePoints(x.slice(300), { minSize: 15 });
  assert.ok(
    cp.changePoints.some((c) => Math.abs(c - (336 - 300)) < 25),
    `change points ${cp.changePoints} vs the planted level shift at ${336 - 300}`,
  );
  assert.throws(() => new TS.HoltWinters({ period: 24 }).fit(x.slice(0, 30)), /at least/);
  assert.throws(() => TS.adfTest([1, 2, 3]), /at least 20/);
});

test("NLP: BPE, TF-IDF, BM25, language models, embeddings, key phrases", () => {
  const g = generate("sentiment", { n: 400, seed: "nlp", noise: 0.05 });
  const texts = g.frame.col("text").values;
  const labels = g.frame.col("sentiment").values;
  const bpe = new NLP.BPE({ vocabSize: 120 }).train(texts.join("\n"));
  assert.ok(bpe.size > 60 && bpe.compression(texts.join(" ")) > 2);
  const sample = "The service was excellent and friendly.";
  assert.equal(bpe.decode(bpe.encode(sample)), sample, "BPE round trip is lossless");
  assert.equal(
    NLP.BPE.fromJSON(JSON.parse(JSON.stringify(bpe.toJSON())))
      .encode(sample)
      .join(),
    bpe.encode(sample).join(),
  );
  const vec = new NLP.TextVectorizer({ mode: "tfidf", ngramRange: [1, 2], minDf: 2 });
  const M = vec.fitTransform(texts);
  close(Math.hypot(...M[0]), 1, 1e-9, "rows are L2 normalised");
  const s = trainTestSplit(texts.length, { testSize: 0.25, stratify: labels, rng: new Rng("s") });
  const y = Int32Array.from(labels, (l) => (l === "positive" ? 1 : 0));
  const lr = new Estimator("logistic", "classification", {}, "n").fit(
    s.train.map((i) => M[i]),
    Int32Array.from(s.train, (i) => y[i]),
    { nClasses: 2 },
  );
  assert.ok(
    accuracy(
      Int32Array.from(s.test, (i) => y[i]),
      lr.predictLabels(s.test.map((i) => M[i])),
    ) > 0.85,
  );
  const nb = new Estimator("mnb", "classification", {}, "n").fit(
    new NLP.TextVectorizer({ mode: "count", minDf: 2 })
      .fitTransform(texts)
      .filter((_, i) => s.train.includes(i)),
    Int32Array.from(s.train, (i) => y[i]),
    { nClasses: 2 },
  );
  assert.ok(nb.raw.topFeatures(vec.vocab, 3).length === 2);
  const index = new NLP.BM25().fit([
    "red apples are sweet fruit",
    "the engine needs fresh oil",
    "oil prices rose again",
    "sweet red wine",
  ]);
  const hits = index.search("engine oil", 3);
  assert.equal(hits[0].index, 1);
  assert.ok(hits[0].score > hits[1].score);
  assert.deepEqual(index.search("zzz", 3), []);
  const corpus = NLP.splitSentences(texts.slice(0, 200).join(" ")).map((t) => NLP.tokenizeWords(t));
  const half = Math.floor(corpus.length * 0.8);
  const ppl = (order) =>
    new NLP.NgramLM({ order }).fit(corpus.slice(0, half)).perplexity(corpus.slice(half));
  assert.ok(ppl(2) < ppl(1), "bigram beats unigram");
  const lm = new NLP.NgramLM({ order: 3 }).fit(corpus);
  const probSum = [...lm.vocab].reduce((acc, w) => acc + lm.prob(w, ["the", "service"]), 0);
  close(probSum, 1, 0.05, "next-word probabilities sum to ~1");
  assert.ok(lm.generate(new Rng("g"), { maxLen: 15 }).length > 0);
  const emb = new NLP.WordEmbeddings({ dim: 12, window: 3, minCount: 3, seed: "e" }).fit(corpus);
  const sim = emb.similar("excellent", 12).map((x) => x.word);
  assert.ok(
    sim.some((w) =>
      [
        "wonderful",
        "reliable",
        "fast",
        "friendly",
        "impressive",
        "smooth",
        "helpful",
        "great",
        "delightful",
      ].includes(w),
    ),
    `neighbours of "excellent": ${sim}`,
  );
  assert.throws(() => emb.similar("qwertyuiop"), /not in the embedding/);
  const kp = NLP.extractKeyphrases(
    "Gradient boosting builds decision trees sequentially. Random forests average decision trees.",
    3,
  );
  assert.ok(kp.some((k) => /decision trees/.test(k.phrase)));
});

test(
  "reinforcement learning: exact dynamic programming, TD control and bandits",
  () => {
    const env = new RL.GridWorld(RL.CLASSIC_GRIDS.small, { slip: 0, stepCost: -0.04 });
    const vi = RL.valueIteration(env, { gamma: 0.95 });
    const pi = RL.policyIteration(env, { gamma: 0.95 });
    vi.V.forEach((v, s) =>
      close(v, pi.V[s], 1e-5, `value iteration and policy iteration agree at state ${s}`),
    );
    const run = RL.rollout(new RL.GridWorld(RL.CLASSIC_GRIDS.small, { slip: 0 }), vi.policy);
    assert.ok(run.reachedGoal && run.path.length <= 8, `optimal path length ${run.path.length}`);
    const ql = RL.trainTabular(env, {
      algorithm: "q-learning",
      episodes: 700,
      seed: "ql",
      epsilonDecay: 0.99,
    });
    assert.ok(
      RL.rollout(new RL.GridWorld(RL.CLASSIC_GRIDS.small, { slip: 0 }), ql.policy).reachedGoal,
    );
    const early = mean(ql.returns.slice(0, 50));
    const late = mean(ql.returns.slice(-50));
    assert.ok(late > early + 0.5, `learning improves return: ${early} -> ${late}`);
    for (const alg of ["sarsa", "expected-sarsa"])
      assert.ok(
        RL.rollout(
          new RL.GridWorld(RL.CLASSIC_GRIDS.small, { slip: 0 }),
          RL.trainTabular(env, { algorithm: alg, episodes: 900, seed: alg, epsilonDecay: 0.99 })
            .policy,
        ).reachedGoal,
        alg,
      );
    const dyna = RL.trainTabular(env, {
      algorithm: "q-learning",
      episodes: 80,
      planningSteps: 20,
      seed: "dyna",
    });
    assert.ok(
      RL.rollout(new RL.GridWorld(RL.CLASSIC_GRIDS.small, { slip: 0 }), dyna.policy).reachedGoal,
      "Dyna-Q learns in few episodes",
    );
    const cliff = new RL.GridWorld(RL.CLASSIC_GRIDS.cliff, {
      slip: 0,
      stepCost: -1,
      trapReward: -100,
      goalReward: 0,
    });
    const qc = RL.trainTabular(cliff, {
      algorithm: "q-learning",
      episodes: 1500,
      seed: "cliff",
      epsilonDecay: 0.995,
      epsilonMin: 0.05,
    });
    const sc = RL.trainTabular(cliff, {
      algorithm: "sarsa",
      episodes: 1500,
      seed: "cliff",
      epsilonDecay: 0.995,
      epsilonMin: 0.05,
    });
    const edgeSteps = (pol) =>
      RL.rollout(
        new RL.GridWorld(RL.CLASSIC_GRIDS.cliff, { slip: 0, stepCost: -1, trapReward: -100 }),
        pol,
      ).path.length;
    assert.ok(
      edgeSteps(qc.policy) <= edgeSteps(sc.policy),
      "Q-learning learns the risky short path, SARSA the safer one",
    );
    assert.throws(() => new RL.GridWorld(["...", ".."], {}), /rectangle/);
    assert.throws(() => new RL.GridWorld(["...", "..."], {}), /start/);
    const arms = [0.2, 0.5, 0.8];
    const ucb = RL.runBandit({ arms, algorithm: "ucb1", steps: 3000, seed: "b" });
    const eps = RL.runBandit({
      arms,
      algorithm: "epsilon-greedy",
      epsilon: 0.3,
      steps: 3000,
      seed: "b",
    });
    const ts = RL.runBandit({ arms, algorithm: "thompson", steps: 3000, seed: "b" });
    assert.ok(
      ucb.bestArmShare > 0.7 && ts.bestArmShare > 0.85,
      `UCB ${ucb.bestArmShare}, Thompson ${ts.bestArmShare}`,
    );
    assert.ok(
      ts.totalRegret < eps.totalRegret,
      "Thompson sampling has less regret than a fixed 30% exploration",
    );
    const cp = new RL.CartPole("phys");
    cp.reset();
    let steps = 0;
    for (;;) {
      const r = cp.step(1);
      steps++;
      if (r.done) break;
    }
    assert.ok(
      steps > 5 && steps < 60,
      `always pushing right topples the pole after ${steps} steps`,
    );
    const rf = RL.trainReinforce({ episodes: 120, seed: "rf" });
    assert.ok(
      mean(rf.returns.slice(-20)) > mean(rf.returns.slice(0, 20)),
      "REINFORCE improves the episode length",
    );
  },
  { timeout: 120000 },
);

test(
  "language model: loss falls far below the uniform baseline and sampling follows the training text",
  () => {
    const text = "the cat sat on the mat. the dog sat on the log. ".repeat(40);
    const events = [];
    const lm = new LanguageModel({
      tokenizer: "char",
      blockSize: 24,
      dim: 32,
      heads: 2,
      layers: 2,
      steps: 220,
      batchSize: 8,
      lr: 0.01,
      evalEvery: 40,
      sampleEvery: 110,
      seed: "lm",
    });
    lm.fit(text, { onStep: (r) => events.push(r), onSample: () => {} });
    assert.ok(
      events[0].loss > events.at(-1).loss * 2,
      `loss ${events[0].loss} -> ${events.at(-1).loss}`,
    );
    assert.ok(
      lm.finalPerplexity < lm.uniformPerplexity / 3,
      `perplexity ${lm.finalPerplexity} vs uniform ${lm.uniformPerplexity}`,
    );
    const out = lm.generateText("the cat ", 40, { temperature: 0.3, rng: new Rng("g") });
    assert.ok(
      /the (cat|dog) sat on the (mat|log)/.test(out) || out.startsWith("the cat sat"),
      `sample: ${out}`,
    );
    const top = lm.nextTokens("the cat sat on the ", 3);
    assert.ok(["m", "l"].includes(top[0].token));
    const att = lm.attention("the cat sat");
    assert.equal(att.tokens.length, 11);
    close(
      att.heads[0][5].reduce((s, v) => s + v, 0),
      1,
      1e-9,
    );
    assert.equal(att.heads[0][2][5], 0, "attention is causal");
    const back = LanguageModel.fromJSON(JSON.parse(JSON.stringify(lm.toJSON())));
    assert.equal(
      back.generateText("the cat ", 20, { temperature: 0, rng: new Rng("x") }),
      lm.generateText("the cat ", 20, { temperature: 0, rng: new Rng("x") }),
    );
    assert.throws(() => new LanguageModel({ dim: 10, heads: 4 }), /divisible/);
    assert.throws(() => new LanguageModel({ blockSize: 64 }).fit("short"), /too short/);
  },
  { timeout: 120000 },
);
