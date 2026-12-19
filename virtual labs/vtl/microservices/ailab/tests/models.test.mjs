// Each estimator must actually learn on problems with known answers, and every serialisable model must predict
// identically after a JSON round trip.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Rng } from "../rng.mjs";
import { generate } from "../synth.mjs";
import {
  fitPlan,
  applyPlanToFrame,
  StandardScaler,
  transformRecords,
  validateRecord,
  fitYeoJohnson,
  yeoJohnson,
  PolynomialFeatures,
  dropCorrelated,
  selectKBest,
} from "../preprocess.mjs";
import {
  frameFromCsv,
  parseCsv,
  profileFrame,
  kFold,
  stratifiedKFold,
  groupKFold,
  timeSeriesSplit,
  trainTestSplit,
  DataError,
  frameFromRecords,
} from "../dataset.mjs";
import { Estimator, loadEstimator, ALGORITHMS, validateParams, searchSpace } from "../models.mjs";
import * as M from "../metrics.mjs";
import { LinearModel, regularizationPath } from "../linear.mjs";
import { KDTree, KNN } from "../instance.mjs";
import { KMeans, GaussianMixture, DBSCAN, Agglomerative, chooseK } from "../cluster.mjs";
import { PCA, TSNE, trustworthiness, mds } from "../decomp.mjs";
import { IsolationForest, DecisionTree, RandomForest, GradientBoosting } from "../trees.mjs";
import { NeuralNet, Autoencoder } from "../neural.mjs";
import { mean, sqDist } from "../linalg.mjs";

const close = (a, b, tol, msg = "") =>
  assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}±${tol}, got ${a}`);

function supervised(kind, params = {}, { testFrac = 0.3, seed = "m", target = null } = {}) {
  const g = generate(kind, { seed, ...params });
  const tgt = target || g.target;
  const fit = fitPlan(g.frame, {
    target: tgt,
    task: g.task === "classification" ? "classification" : "regression",
  });
  const s = trainTestSplit(fit.X.length, { testSize: testFrac, rng: new Rng("split") });
  const pick = (A, idx) => idx.map((i) => A[i]);
  return {
    plan: fit.plan,
    task: fit.task,
    K: fit.classes?.length || 0,
    Xtr: pick(fit.X, s.train),
    ytr:
      fit.task === "classification"
        ? Int32Array.from(s.train, (i) => fit.y[i])
        : Float64Array.from(s.train, (i) => fit.y[i]),
    Xte: pick(fit.X, s.test),
    yte:
      fit.task === "classification"
        ? Int32Array.from(s.test, (i) => fit.y[i])
        : Float64Array.from(s.test, (i) => fit.y[i]),
  };
}

const accuracyOf = (est, d) => M.accuracy(d.yte, est.predictLabels(d.Xte));

test("the catalogue has a valid schema for every algorithm and rejects bad parameters", () => {
  for (const [id, a] of Object.entries(ALGORITHMS)) {
    const defaults = validateParams(a.params, {}, id);
    assert.ok(a.tasks.length >= 1, id);
    for (const task of a.tasks) new Estimator(id, task, defaults, "x");
    searchSpace(id);
  }
  assert.throws(() => validateParams(ALGORITHMS.forest.params, { nTrees: 0 }), /between/);
  assert.throws(() => validateParams(ALGORITHMS.forest.params, { nope: 1 }), /Unknown parameter/);
  assert.throws(() => validateParams(ALGORITHMS.tree.params, { criterion: "magic" }), /one of/);
  assert.throws(() => new Estimator("lasso", "classification"), /does not support/);
});

test("classification: every algorithm beats the baseline on a known problem and survives serialisation", () => {
  const d = supervised("classification", {
    n: 500,
    features: 8,
    informative: 4,
    redundant: 2,
    classSep: 1.6,
  });
  const base = accuracyOf(
    new Estimator("dummy", "classification").fit(d.Xtr, d.ytr, { nClasses: d.K }),
    d,
  );
  const results = {};
  for (const algo of [
    "logistic",
    "tree",
    "forest",
    "gbm",
    "knn",
    "gnb",
    "lda",
    "qda",
    "centroid",
    "svm",
    "mlp",
  ]) {
    const params =
      algo === "mlp"
        ? { epochs: 60, hidden: [16] }
        : algo === "forest"
          ? { nTrees: 30 }
          : algo === "gbm"
            ? { nEstimators: 60 }
            : {};
    const est = new Estimator(algo, "classification", params, "seed").fit(d.Xtr, d.ytr, {
      nClasses: d.K,
    });
    const acc = accuracyOf(est, d);
    results[algo] = acc;
    assert.ok(acc > base + 0.1, `${algo} accuracy ${acc} vs baseline ${base}`);
    const proba = est.predictProba(d.Xte);
    for (const p of proba.slice(0, 20))
      close(
        p.reduce((s, v) => s + v, 0),
        1,
        1e-9,
        `${algo} probabilities sum to 1`,
      );
    const again = loadEstimator(JSON.parse(JSON.stringify(est.toJSON())));
    assert.deepEqual(
      Array.from(again.predictLabels(d.Xte)),
      Array.from(est.predictLabels(d.Xte)),
      `${algo} round trip`,
    );
    const p2 = again.predictProba(d.Xte);
    proba
      .slice(0, 10)
      .forEach((p, i) => p.forEach((v, k) => close(v, p2[i][k], 1e-9, `${algo} proba round trip`)));
  }
  assert.ok(
    results.forest > 0.8 && results.gbm > 0.8 && results.logistic > 0.8,
    JSON.stringify(results),
  );
});

test("non-linear problems: trees, kernels, k-NN and networks solve what linear models cannot", () => {
  const circles = supervised("circles", { n: 500, noise: 0.06 });
  const lin = accuracyOf(
    new Estimator("logistic", "classification").fit(circles.Xtr, circles.ytr, { nClasses: 2 }),
    circles,
  );
  assert.ok(lin < 0.65, `linear model on circles: ${lin}`);
  for (const [algo, params, min] of [
    ["svm", { C: 5 }, 0.93],
    ["knn", {}, 0.93],
    ["forest", { nTrees: 40 }, 0.9],
    ["gbm", { nEstimators: 80 }, 0.9],
    ["mlp", { epochs: 120, hidden: [12, 12], activation: "tanh" }, 0.9],
  ]) {
    const acc = accuracyOf(
      new Estimator(algo, "classification", params, "s").fit(circles.Xtr, circles.ytr, {
        nClasses: 2,
      }),
      circles,
    );
    assert.ok(acc > min, `${algo} on circles: ${acc}`);
  }
  const xor = supervised("xor", { n: 400, noise: 0.15 });
  assert.ok(
    accuracyOf(
      new Estimator(
        "mlp",
        "classification",
        { epochs: 120, hidden: [8], activation: "tanh", lr: 0.02 },
        "x",
      ).fit(xor.Xtr, xor.ytr, { nClasses: 2 }),
      xor,
    ) > 0.92,
  );
  assert.ok(
    accuracyOf(
      new Estimator("logistic", "classification").fit(xor.Xtr, xor.ytr, { nClasses: 2 }),
      xor,
    ) < 0.65,
  );
});

test("regression: coefficients are recovered and non-linear targets are learned", () => {
  const g = generate("linear", { n: 600, features: 5, informative: 3, noise: 0.5, seed: "lin" });
  const fit = fitPlan(g.frame, { target: "y", task: "regression", numeric: { scale: "none" } });
  const ols = new LinearModel({ penalty: "none" }).fit(fit.X, fit.y);
  const summary = ols.summary(fit.featureNames);
  assert.ok(summary.r2 > 0.95);
  const sig = summary.coefficients.filter((c) => c.term !== "(intercept)" && c.p < 0.001);
  assert.equal(sig.length, 3, "exactly the three informative features are significant");
  const noise = summary.coefficients.filter((c) => c.term !== "(intercept)" && c.p >= 0.001);
  assert.equal(noise.length, 2);
  for (const c of summary.coefficients) assert.ok(c.ciLow <= c.estimate && c.estimate <= c.ciHigh);
  assert.ok(Math.abs(summary.residualStdError - 0.5) < 0.1);
  const lasso = new LinearModel({ penalty: "lasso", alpha: 0.1 }).fit(fit.X, fit.y);
  assert.ok(
    Array.from(lasso.coef).filter((c) => Math.abs(c) < 1e-9).length >= 1,
    "lasso zeroes weak coefficients",
  );
  const ridge = new LinearModel({ penalty: "ridge", alpha: 100 }).fit(fit.X, fit.y);
  assert.ok(Math.hypot(...ridge.coef) < Math.hypot(...ols.coef), "ridge shrinks");
  const path = regularizationPath(fit.X, fit.y, { nAlphas: 15 });
  assert.ok(
    path.path[0].nonzero <= path.path.at(-1).nonzero,
    "more features enter as alpha shrinks",
  );
  const f1 = supervised("friedman", { n: 800, variant: 1, noise: 0.5, seed: "fr" });
  const base = M.r2(
    f1.yte,
    new Estimator("dummy", "regression").fit(f1.Xtr, f1.ytr).predictValues(f1.Xte),
  );
  const linr = M.r2(
    f1.yte,
    new Estimator("ridge", "regression").fit(f1.Xtr, f1.ytr).predictValues(f1.Xte),
  );
  for (const [algo, params] of [
    ["forest", { nTrees: 40 }],
    ["gbm", { nEstimators: 150, maxDepth: 4 }],
    ["mlp", { epochs: 120, hidden: [32, 16] }],
    ["knn", { k: 7 }],
  ]) {
    const est = new Estimator(algo, "regression", params, "f").fit(f1.Xtr, f1.ytr);
    const r2 = M.r2(f1.yte, est.predictValues(f1.Xte));
    assert.ok(r2 > Math.max(base + 0.4, linr - 0.05), `${algo} r2 ${r2} (ridge ${linr})`);
    const back = loadEstimator(JSON.parse(JSON.stringify(est.toJSON())));
    back
      .predictValues(f1.Xte.slice(0, 10))
      .forEach((v, i) =>
        close(v, est.predictValues(f1.Xte.slice(0, 10))[i], 1e-9, `${algo} regression round trip`),
      );
  }
  assert.ok(
    M.r2(
      f1.yte,
      new Estimator("gbm", "regression", { nEstimators: 150, loss: "huber" })
        .fit(f1.Xtr, f1.ytr)
        .predictValues(f1.Xte),
    ) > 0.6,
  );
});

test("decision tree: exact fit on separable data, pruning, rules and decision path", () => {
  const X = Array.from({ length: 100 }, (_, i) => Float64Array.of(i, (i * 7) % 13));
  const y = Int32Array.from(X, (r) => (r[0] >= 50 ? 1 : 0));
  const t = new DecisionTree({ task: "classification", maxDepth: 5 }).fit(X, y, { nClasses: 2 });
  assert.equal(M.accuracy(y, t.predict(X)), 1);
  assert.equal(t.leaves, 2, "one split suffices");
  assert.match(t.toText(["score", "noise"], ["fail", "pass"]), /score <= 49\.5/);
  const path = t.decisionPath(Float64Array.of(70, 3), ["score", "noise"], ["fail", "pass"]);
  assert.equal(path.prediction.class, "pass");
  assert.equal(path.steps[0].direction, "right");
  const noisy = supervised("classification", { n: 400, flip: 0.15, seed: "prune" });
  const big = new DecisionTree({ task: "classification", maxDepth: 20, minSamplesLeaf: 1 }).fit(
    noisy.Xtr,
    noisy.ytr,
    { nClasses: 2 },
  );
  const pruned = new DecisionTree({ task: "classification", maxDepth: 20, ccpAlpha: 0.01 }).fit(
    noisy.Xtr,
    noisy.ytr,
    { nClasses: 2 },
  );
  assert.ok(
    pruned.leaves < big.leaves,
    `pruning reduces leaves: ${pruned.leaves} vs ${big.leaves}`,
  );
  assert.ok(big.pruningPath().alphas.length > 2);
  const w = new DecisionTree({ task: "classification", classWeight: "balanced" }).fit(
    noisy.Xtr,
    noisy.ytr,
    { nClasses: 2 },
  );
  assert.ok(w.leaves >= 1);
  const imp = big.featureImportance();
  close(
    imp.reduce((s, v) => s + v, 0),
    1,
    1e-9,
  );
});

test("random forest: out-of-bag score tracks held-out accuracy; boosting stops early", () => {
  const d = supervised("classification", { n: 700, seed: "oob" });
  const rf = new RandomForest({ task: "classification", nTrees: 60, seed: "rf" }).fit(
    d.Xtr,
    d.ytr,
    { nClasses: 2 },
  );
  assert.ok(rf.oobCoverage > 0.99);
  close(rf.oobScore, M.accuracy(d.yte, rf.predict(d.Xte)), 0.08, "OOB vs test accuracy");
  const g = new GradientBoosting({
    task: "classification",
    nEstimators: 400,
    learningRate: 0.2,
    maxDepth: 4,
    earlyStoppingRounds: 8,
    seed: "g",
  }).fit(d.Xtr, d.ytr, { nClasses: 2 });
  assert.ok(
    g.stoppedEarly && g.rounds.length < 400,
    `early stopping used ${g.rounds.length} rounds`,
  );
  const staged = g.stagedLoss(d.Xte, d.yte);
  assert.equal(staged.length, g.rounds.length);
  assert.ok(g.history.at(-1).train < g.history[0].train);
  const reg = supervised("friedman", { n: 500, seed: "abs" });
  for (const loss of ["squared", "absolute", "huber"]) {
    const m = new GradientBoosting({
      task: "regression",
      loss,
      nEstimators: 80,
      maxDepth: 3,
      seed: "l",
    }).fit(reg.Xtr, reg.ytr);
    assert.ok(M.r2(reg.yte, m.predict(reg.Xte)) > 0.5, `gbm ${loss}`);
  }
  const multi = supervised("blobs", { n: 450, classes: 4, separation: 3.5, seed: "mc" });
  const gm = new GradientBoosting({ task: "classification", nEstimators: 40, seed: "mc" }).fit(
    multi.Xtr,
    multi.ytr,
    { nClasses: 4 },
  );
  assert.ok(M.accuracy(multi.yte, gm.predict(multi.Xte)) > 0.9);
});

test("k-NN uses the KD-tree correctly and explains its predictions", () => {
  const rng = new Rng("kd");
  const pts = Array.from({ length: 400 }, () => Float64Array.from({ length: 3 }, () => rng.norm()));
  const tree = new KDTree(pts, { leafSize: 8 });
  for (let t = 0; t < 20; t++) {
    const q = Float64Array.from({ length: 3 }, () => rng.norm());
    const brute = pts
      .map((p, i) => ({ i, d: Math.sqrt(sqDist(p, q)) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 5);
    const got = tree.query(q, 5);
    assert.deepEqual(
      got.map((g) => g.index),
      brute.map((b) => b.i),
    );
    const inRadius = tree.radius(q, 0.8).sort((a, b) => a - b);
    assert.deepEqual(
      inRadius,
      pts.map((p, i) => (Math.sqrt(sqDist(p, q)) <= 0.8 ? i : -1)).filter((i) => i >= 0),
    );
  }
  const knn = new KNN({ k: 3 }).fit(
    [Float64Array.of(0, 0), Float64Array.of(0, 1), Float64Array.of(5, 5), Float64Array.of(5, 6)],
    Int32Array.of(0, 0, 1, 1),
    { nClasses: 2 },
  );
  assert.equal(knn.predict([Float64Array.of(0.2, 0.4), Float64Array.of(4.8, 5.5)]).join(), "0,1");
  assert.equal(knn.explain(Float64Array.of(0, 0.2)).length, 3);
});

test("clustering recovers known structure", () => {
  const g = generate("blobs", { n: 450, classes: 3, spread: 0.6, separation: 4, seed: "cl" });
  const fit = fitPlan(g.frame.select(["x1", "x2"]), { numeric: { scale: "none" } });
  const truth = g.frame.col("label").values.map(Number);
  const km = new KMeans({ k: 3, seed: "km" }).fit(fit.X);
  assert.ok(M.adjustedRand(truth, Array.from(km.labels)) > 0.95);
  assert.ok(M.silhouette(fit.X, km.labels).mean > 0.6);
  assert.ok(km.sizes.every((s) => s > 100));
  const mini = new KMeans({ k: 3, miniBatch: 64, seed: "mb" }).fit(fit.X);
  assert.ok(M.adjustedRand(truth, Array.from(mini.labels)) > 0.9);
  const gmm = new GaussianMixture({ k: 3, covariance: "full", seed: "g" }).fit(fit.X);
  assert.ok(M.adjustedRand(truth, Array.from(gmm.predict(fit.X))) > 0.95);
  const bic = [1, 2, 3, 4, 5].map(
    (k) => new GaussianMixture({ k, seed: "b", nInit: 2 }).fit(fit.X).bic,
  );
  assert.equal(
    bic.indexOf(Math.min(...bic)) + 1,
    3,
    `BIC picks 3 components: ${bic.map((b) => b.toFixed(0))}`,
  );
  const ag = new Agglomerative({ k: 3, linkage: "ward" }).fit(fit.X.slice(0, 200));
  assert.ok(M.adjustedRand(truth.slice(0, 200), Array.from(ag.labels)) > 0.9);
  assert.equal(ag.suggestK(8).k, 3);
  assert.ok(ag.copheneticCorrelation(fit.X.slice(0, 200)) > 0.7);
  const sel = chooseK(fit.X, { kMin: 2, kMax: 7, seed: "ck" });
  assert.equal(sel.suggestions.silhouette, 3);
  const moons = generate("moons", { n: 400, noise: 0.06, seed: "mo" });
  const mfit = fitPlan(moons.frame.select(["x1", "x2"]), { numeric: { scale: "none" } });
  const db = new DBSCAN({ eps: 0.2, minSamples: 5 }).fit(mfit.X);
  assert.equal(db.nClusters, 2);
  assert.ok(
    M.adjustedRand(
      moons.frame
        .col("label")
        .values.map(Number)
        .filter((_, i) => db.labels[i] >= 0),
      Array.from(db.labels).filter((l) => l >= 0),
    ) > 0.9,
  );
  assert.ok(
    M.adjustedRand(
      moons.frame.col("label").values.map(Number),
      Array.from(new KMeans({ k: 2, seed: "m" }).fit(mfit.X).labels),
    ) < 0.7,
    "k-means fails on moons where DBSCAN works",
  );
});

test("PCA, MDS and t-SNE preserve structure", () => {
  const rng = new Rng("pca");
  const X = Array.from({ length: 300 }, () => {
    const a = rng.norm() * 5;
    const b = rng.norm() * 2;
    return Float64Array.of(a + b * 0.1, 0.5 * a + rng.norm() * 0.2, b, rng.norm() * 0.1);
  });
  const pca = new PCA({ nComponents: 2 }).fit(X);
  assert.ok(pca.cumulativeRatio[1] > 0.97);
  const back = pca.inverseTransform(pca.transform(X));
  assert.ok(mean(X.map((r, i) => sqDist(r, back[i]))) < 0.1);
  const full = new PCA().fit(X);
  assert.ok(full.reconstructionError(X).every((e) => e < 1e-8));
  const wh = new PCA({ nComponents: 2, whiten: true }).fit(X).transform(X);
  close(mean(wh.map((r) => r[0] ** 2)), 1, 0.02);
  const g = generate("blobs", { n: 200, classes: 3, spread: 0.5, separation: 5, seed: "t" });
  const Z = fitPlan(g.frame.select(["x1", "x2"]), { numeric: { scale: "standard" } }).X;
  const hi = Z.map((r) =>
    Float64Array.from([r[0], r[1], r[0] * 2 + 0.01 * r[1], r[1] - r[0], 0.5 * r[0]]),
  );
  const tsne = new TSNE({ perplexity: 20, iterations: 350, seed: "ts" }).fit(hi.slice(0, 150));
  assert.ok(trustworthiness(hi.slice(0, 150), tsne.embedding, 5) > 0.9);
  assert.ok(tsne.klHistory.at(-1).kl < tsne.klHistory[0].kl);
  const m = mds(hi.slice(0, 60), 2);
  assert.ok(m.explained[0] + m.explained[1] > 0.95);
});

test("isolation forest and autoencoder rank planted anomalies highest", () => {
  const rng = new Rng("anom");
  const X = Array.from({ length: 400 }, () => Float64Array.of(rng.norm(), rng.norm(), rng.norm()));
  const out = Array.from({ length: 12 }, () =>
    Float64Array.of(rng.uniform(6, 9), rng.uniform(-9, -6), rng.uniform(6, 9)),
  );
  const all = [...X, ...out];
  const y = all.map((_, i) => (i >= 400 ? 1 : 0));
  const iso = new IsolationForest({ nTrees: 120, contamination: 0.03, seed: "if" }).fit(all);
  assert.ok(M.aucRoc(y, iso.scoreSamples(all)) > 0.98);
  const ae = new Autoencoder({
    hidden: [6],
    bottleneck: 2,
    epochs: 80,
    contamination: 0.03,
    seed: "ae",
  }).fit(X);
  assert.ok(M.aucRoc(y, ae.scoreSamples(all)) > 0.95);
  const back = new IsolationForest().constructor.fromJSON(JSON.parse(JSON.stringify(iso.toJSON())));
  assert.deepEqual(back.scoreSamples(out.slice(0, 3)), iso.scoreSamples(out.slice(0, 3)));
});

test("neural net training: early stopping, determinism, divergence guard, class weights", () => {
  const d = supervised("moons", { n: 400, noise: 0.15, seed: "nn" });
  const a = new NeuralNet({ task: "classification", hidden: [16], epochs: 80, seed: "det" }).fit(
    d.Xtr,
    d.ytr,
    { nClasses: 2 },
  );
  const b = new NeuralNet({ task: "classification", hidden: [16], epochs: 80, seed: "det" }).fit(
    d.Xtr,
    d.ytr,
    { nClasses: 2 },
  );
  assert.deepEqual(Array.from(a.predict(d.Xte)), Array.from(b.predict(d.Xte)));
  assert.ok(a.history.length <= 80 && a.bestEpoch >= 1);
  assert.ok(a.history.at(-1).trainLoss < a.history[0].trainLoss);
  assert.ok(M.accuracy(d.yte, a.predict(d.Xte)) > 0.85);
  assert.throws(
    () =>
      new NeuralNet({
        task: "regression",
        hidden: [8],
        lr: 1e6,
        epochs: 5,
        optimizer: "sgd",
        gradClip: 0,
        validationFraction: 0,
      }).fit(
        d.Xtr,
        Float64Array.from(d.ytr, (v) => v * 1000),
        {},
      ),
    /diverged|NaN/i,
  );
  assert.throws(() => new NeuralNet({ hidden: [0] }), /hidden/);
  const acts = a.activations(d.Xte[0]);
  assert.equal(acts.length, 1);
  assert.equal(acts[0].values.length, 16);
  const skew = supervised("classification", { n: 600, imbalance: 0.08, seed: "imb" });
  const plain = new NeuralNet({ task: "classification", hidden: [8], epochs: 50, seed: "w" }).fit(
    skew.Xtr,
    skew.ytr,
    { nClasses: 2 },
  );
  const weighted = new NeuralNet({
    task: "classification",
    hidden: [8],
    epochs: 50,
    seed: "w",
    classWeight: "balanced",
  }).fit(skew.Xtr, skew.ytr, { nClasses: 2 });
  const rec = (m) =>
    M.classificationReport(skew.yte, m.predict(skew.Xte), [0, 1]).perClass[1].recall;
  assert.ok(
    rec(weighted) >= rec(plain),
    `balanced weights improve minority recall: ${rec(weighted)} vs ${rec(plain)}`,
  );
});

test("data layer: CSV parsing, type inference, profiling, splits", () => {
  const csv =
    'id,name,score,passed,when,note\n1,"Smith, J",85.5,yes,2024-01-05,"said ""hi"""\n2,Lee,,no,2024-02-10,\n3,Kim,70,yes,2024-03-15,ok\n';
  const p = parseCsv(csv);
  assert.equal(p.rows[0][1], "Smith, J");
  assert.equal(p.rows[0][5], 'said "hi"');
  const f = frameFromCsv(csv);
  assert.deepEqual(
    f.schema().map((c) => c.type),
    ["numeric", "categorical", "numeric", "boolean", "datetime", "categorical"],
  );
  assert.equal(f.col("score").values[1], null);
  assert.equal(frameFromCsv("a;b\n1;2\n3;4").names.join(), "a,b");
  assert.throws(() => parseCsv('a,b\n"unterminated,1'), /Unterminated/);
  assert.throws(() => parseCsv("a,b\n1,2\n3,4", { maxRows: 1 }), /more than/);
  const g = generate("credit", { n: 600, seed: "prof", bias: 0.8 });
  const prof = profileFrame(g.frame, { target: "default" });
  assert.ok(prof.columns.find((c) => c.name === "income").missingPct > 0);
  assert.ok(prof.targetAssociation[0].mutualInfoBits > 0);
  const leaky = frameFromRecords(
    Array.from({ length: 200 }, (_, i) => ({
      x: i,
      leak: i % 2 ? "a" : "b",
      y: i % 2 ? "a" : "b",
    })),
  );
  assert.ok(
    profileFrame(leaky, { target: "y" }).warnings.some((w) => w.code === "possible_leakage"),
  );
  const folds = stratifiedKFold(
    Array.from({ length: 100 }, (_, i) => (i < 80 ? 0 : 1)),
    5,
    { rng: new Rng("s") },
  );
  for (const fd of folds)
    close(fd.test.filter((i) => i >= 80).length, 4, 1, "class balance per fold");
  const all = new Set(folds.flatMap((x) => x.test));
  assert.equal(all.size, 100);
  assert.throws(() => stratifiedKFold([0, 0, 0, 1], 3), /needs at least/);
  const gk = groupKFold(
    Array.from({ length: 60 }, (_, i) => `g${i % 10}`),
    5,
  );
  for (const fd of gk)
    assert.ok(
      !fd.train.some((i) => fd.test.some((j) => j % 10 === i % 10)),
      "no group appears on both sides",
    );
  const ts = timeSeriesSplit(100, 4);
  for (const fd of ts) assert.ok(Math.max(...fd.train) < Math.min(...fd.test));
  assert.equal(kFold(10, 3).flatMap((x) => x.test).length, 10);
});

test("preprocessing plan: fitted on training rows only, serves raw records, flags bad input", () => {
  const g = generate("credit", { n: 500, seed: "plan", missing: 0.1 });
  const fit = fitPlan(g.frame, {
    target: "default",
    numeric: { scale: "standard", power: false },
    categorical: { encode: "onehot" },
  });
  assert.equal(fit.plan.classes.join(), "no,yes");
  assert.ok(fit.featureNames.includes("employment=salaried"));
  assert.ok(fit.featureNames.includes("income__missing"));
  const rec = g.frame.records(3);
  const viaFrame = applyPlanToFrame(fit.plan, g.frame.take([0, 1, 2]));
  const viaRecords = transformRecords(fit.plan, rec);
  viaFrame.forEach((r, i) =>
    r.forEach((v, j) => close(v, viaRecords[i][j], 1e-12, "frame and record paths agree")),
  );
  const bad = validateRecord(fit.plan, { age: "abc", income: 1e12, employment: "astronaut" });
  assert.ok(bad.some((b) => b.field === "age" && b.level === "error"));
  assert.ok(bad.some((b) => b.field === "income" && /outside/.test(b.message)));
  assert.ok(bad.some((b) => b.field === "employment" && /unseen/.test(b.message)));
  const empty = transformRecords(fit.plan, [{}]);
  assert.ok(empty[0].every(Number.isFinite), "missing inputs are imputed, not NaN");
  const te = fitPlan(g.frame, { target: "default", categorical: { encode: "target" } });
  assert.ok(
    te.featureNames.includes("employment") &&
      !te.featureNames.some((n) => n.startsWith("employment=")),
  );
  const poly = fitPlan(g.frame, { target: "default", polynomial: { degree: 2, maxBase: 3 } });
  assert.ok(poly.featureNames.some((n) => n.includes("*")));
  assert.equal(poly.X[0].length, poly.featureNames.length);
  assert.throws(() => fitPlan(g.frame, { target: "region", task: "regression" }), /numeric target/);
  const lam = fitYeoJohnson(Array.from({ length: 300 }, (_, i) => Math.exp(i / 60)));
  assert.ok(lam < 1, `right-skewed data prefers lambda < 1 (got ${lam})`);
  close(yeoJohnson(0, 0.7), 0, 1e-12);
  const pf = new PolynomialFeatures(2).fit([Float64Array.of(1, 2)]);
  assert.deepEqual(Array.from(pf.transform([Float64Array.of(3, 4)])[0]), [3, 4, 9, 12, 16]);
  assert.deepEqual(
    dropCorrelated(
      [
        Float64Array.of(1, 2, 5),
        Float64Array.of(2, 4, 1),
        Float64Array.of(3, 6, 4),
        Float64Array.of(4, 8, 2),
      ],
      0.95,
    ),
    [0, 2],
  );
  const sk = selectKBest(fit.X, fit.y, 3, { task: "classification", names: fit.featureNames });
  assert.equal(sk.keep.length, 3);
  const sc = new StandardScaler().fit(fit.X);
  close(mean(sc.transform(fit.X).map((r) => r[0])), 0, 1e-9);
});

test("metrics agree with hand-computed values", () => {
  const y = [1, 1, 0, 0, 1, 0, 1, 0];
  const p = [0.9, 0.8, 0.3, 0.6, 0.4, 0.2, 0.7, 0.1];
  const auc = M.aucRoc(y, p);
  const roc = M.rocCurve(y, p);
  close(auc, roc.auc, 1e-12);
  close(auc, 15 / 16, 1e-12);
  const hard = p.map((v) => (v >= 0.5 ? 1 : 0));
  const rep = M.classificationReport(y, hard, [0, 1]);
  close(rep.accuracy, 6 / 8, 1e-12);
  close(rep.perClass[1].precision, 3 / 4, 1e-12);
  close(rep.perClass[1].recall, 3 / 4, 1e-12);
  close(
    M.logLoss(
      y,
      p.map((v) => [1 - v, v]),
    ),
    y.reduce((sum, yi, i) => sum - Math.log(yi === 1 ? p[i] : 1 - p[i]), 0) / y.length,
    1e-12,
  );
  close(
    M.logLoss(
      y,
      p.map((v) => [1 - v, v]),
    ),
    3.2029 / 8,
    1e-3,
  );
  close(
    M.brierScore(
      y,
      p.map((v) => [1 - v, v]),
    ),
    (2 * y.reduce((s, yi, i) => s + (p[i] - yi) ** 2, 0)) / y.length,
    1e-12,
  );
  close(M.rmse([1, 2, 3], [1, 2, 6]), Math.sqrt(3), 1e-12);
  close(M.r2([1, 2, 3, 4], [1, 2, 3, 4]), 1, 1e-12);
  close(M.r2([1, 2, 3, 4], [2.5, 2.5, 2.5, 2.5]), 0, 1e-12);
  assert.equal(M.adjustedRand([0, 0, 1, 1], [1, 1, 0, 0]), 1);
  close(M.normalizedMutualInfo([0, 0, 1, 1], [1, 1, 0, 0]), 1, 1e-12);
  const thr = M.bestThreshold(y, p, { criterion: "f1" });
  assert.ok(thr.f1 >= rep.perClass[1].f1);
  const cal = M.calibration(
    [1, 0, 1, 0],
    [
      [0.1, 0.9],
      [0.9, 0.1],
      [0.2, 0.8],
      [0.7, 0.3],
    ],
    5,
  );
  assert.ok(cal.ece >= 0 && cal.ece < 0.3);
  const ci = M.bootstrapCI(M.accuracy, y, hard, { iterations: 200, rng: new Rng("ci") });
  assert.ok(ci.lower <= ci.estimate && ci.estimate <= ci.upper);
  assert.throws(() => M.score("nonsense", [0], {}), /Unknown metric/);
});
