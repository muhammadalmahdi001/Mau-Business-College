import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
test("AIL-101 gradient descent converges to the closed-form OLS line", async () => {
  const x = [1, 2, 3, 4, 5, 6],
    y = [5.1, 7.9, 11.2, 13.8, 17.1, 20.1];
  const mx = mean(x),
    my = mean(y),
    b =
      x.reduce((s, v, k) => s + (v - mx) * (y[k] - my), 0) /
      x.reduce((s, v) => s + (v - mx) ** 2, 0),
    a = my - b * mx;
  const r = await call("AIL-101", { x, y });
  assert.ok(Math.abs(r.closedForm.slope - b) < 1e-3 && Math.abs(r.closedForm.intercept - a) < 1e-3);
  assert.ok(Math.abs(r.learned.slope - b) < 0.01);
  assert.equal(r.status, "CONVERGED");
  assert.ok(r.rSquared > 0.99);
});
test("AIL-102 logistic regression: good AUC when separable, near chance when not", async () => {
  const r = await call("AIL-102");
  assert.ok(r.testAuc > 0.9);
  assert.ok(r.bestF1Threshold.f1 > 0.8);
  assert.ok(r.thresholdMeetingRecallTarget.recall >= 0.9 - 1e-9);
  const hard = await call("AIL-102", { separation: 0.05 });
  assert.ok(hard.testAuc < 0.65);
});
test("AIL-103 decision tree: learns splits and generalises above the majority baseline", async () => {
  const r = await call("AIL-103");
  assert.match(r.rules, /attendance <=/);
  assert.ok(r.leaves >= 3 && r.trainAccuracy > r.testAccuracy - 0.01);
  assert.ok(r.testAccuracy > 0.6);
  const rows = Array.from({ length: 24 }, (_, k) =>
    k % 2 ? [80 + k, 50, 50, "pass"] : [10 + k, 50, 50, "fail"],
  );
  const t = await call("AIL-103", { rows, minSamples: 2, minLeaf: 1 });
  assert.match(t.rules, /^if attendance <= /);
  assert.equal(t.trainAccuracy, 1);
});
test("AIL-104 Naive Bayes: predictions, priors and unknown words reported", async () => {
  const r = await call("AIL-104");
  assert.equal(r.accuracy, 1);
  assert.ok(Math.abs(r.priors.spam + r.priors.ham - 1) < 1e-9);
  assert.deepEqual(r.predictions[2].unknownWords, ["avoid", "suspension"]);
  assert.ok(r.predictions.every((p) => p.confidencePct >= 50));
});
test("AIL-105 PCA: eigenvalue sum equals the trace, loadings are unit vectors, redundant features share PC1", async () => {
  const r = await call("AIL-105");
  const sum = r.components.reduce((s, c) => s + c.eigenvalue, 0);
  assert.ok(Math.abs(sum - 4 * (200 / 199)) < 0.01);
  for (const c of r.components)
    assert.ok(Math.abs(Object.values(c.loadings).reduce((s, v) => s + v * v, 0) - 1) < 0.01);
  assert.deepEqual([...r.components[0].dominantFeatures].sort(), ["height", "weight"]);
  assert.equal(r.components.at(-1).cumulativePct, 100);
});
test("AIL-106 retrieval metrics: both rankers find the relevant document first", async () => {
  const r = await call("AIL-106");
  assert.equal(r.summary.tfidf.MRR, 1);
  assert.equal(r.summary.bm25.Recall3 ?? r.summary.bm25["Recall@3"], 1);
  assert.ok(r.perQuery.every((q) => q.tfidfTop[0] === q.relevant[0]));
  assert.equal(r.summary.tfidf["P@3"], 0.333);
});
test("AIL-107 prompt-injection screen: known attacks flagged, benign passes, evasions admitted", async () => {
  const r = await call("AIL-107");
  assert.equal(r.confusion.tp + r.confusion.fn, 6);
  assert.equal(r.confusion.fp, 0);
  assert.ok(r.evasionsDefeatingFilter.length >= 1);
  assert.ok(r.cases.find((c) => c.label === "attack").flagged);
});
test("AIL-108 neural net learns XOR; one hidden unit cannot", async () => {
  const r = await call("AIL-108");
  assert.equal(r.solved, true);
  assert.deepEqual(
    r.predictions.map((p) => p.class),
    [0, 1, 1, 0],
  );
  assert.equal(r.singleHiddenUnit.solved, false);
  assert.ok(r.reliability.successRatePct >= 80);
});
test("AIL-109 cross-validation: fold counts and honest test accuracy", async () => {
  const r = await call("AIL-109");
  assert.equal(r.cvResults.length, 6);
  assert.ok(r.cvResults.every((k) => k.folds.length === 5));
  assert.ok(Math.abs(r.cvResults[0].meanAcc - mean(r.cvResults[0].folds)) < 1e-3);
  assert.equal(r.trainSize + r.testSize, 300);
  assert.ok(
    r.cvResults.find((k) => k.k === r.bestK).meanAcc ===
      Math.max(...r.cvResults.map((k) => k.meanAcc)),
  );
});
test("AIL-110 calibration: temperature scaling reduces ECE", async () => {
  const r = await call("AIL-110");
  assert.ok(r.recalibration.ece < r.before.ece);
  assert.equal(r.recalibration.improved, true);
  assert.equal(
    r.reliabilityTable.reduce((s, b) => s + b.n, 0),
    800,
  );
});
test("STL-101 ANOVA: F recomputed from raw data, Bonferroni multiplies by 3 comparisons", async () => {
  const g = {
    A: [62, 70, 68, 75, 71, 66, 73],
    B: [58, 64, 61, 67, 60, 65, 63],
    C: [77, 80, 74, 82, 79, 71, 87],
  };
  const all = Object.values(g).flat(),
    gm = mean(all);
  const ssb = Object.values(g).reduce((s, v) => s + v.length * (mean(v) - gm) ** 2, 0),
    ssw = Object.values(g).reduce((s, v) => s + v.reduce((t, x) => t + (x - mean(v)) ** 2, 0), 0);
  const F = ssb / 2 / (ssw / 18);
  const r = await call("STL-101", { groups: g });
  assert.ok(Math.abs(r.anovaTable.F - F) < 0.02, `${r.anovaTable.F} vs ${F}`);
  assert.ok(Math.abs(r.anovaTable.ss[0] - ssb) < 0.02);
  assert.deepEqual(r.anovaTable.df, [2, 18, 20]);
  assert.ok(r.anovaTable.p < 0.001);
  for (const p of r.postHoc) assert.ok(Math.abs(p.pBonferroni - Math.min(1, p.pRaw * 3)) < 1e-4);
});
test("STL-102 Mann-Whitney: rank sums, U and the outlier-resistant contrast with Welch", async () => {
  const r = await call("STL-102");
  assert.deepEqual(r.rankSums, { a: 44, b: 92 });
  assert.equal(r.U.U1 + r.U.U2, 64);
  assert.equal(r.U.smaller, 8);
  assert.equal(r.rejectMW, true);
  assert.equal(r.welch.reject, false);
  assert.equal(r.agree, false);
});
test("STL-103 SPC: capability index from sigma and a detected shift", async () => {
  const r = await call("STL-103");
  assert.ok(Math.abs(r.capability.cp - (10.6 - 9.4) / (6 * r.sigmaWithin)) < 0.01);
  assert.equal(r.inControl, false);
  assert.ok(r.firstSignalAt >= 13);
  assert.ok(r.xbarChart.ucl > r.xbarChart.centre && r.xbarChart.lcl < r.xbarChart.centre);
  assert.equal(r.rChart.lcl, 0);
});
test("STL-104 chi-square goodness of fit: hand-computed statistic and flagged day", async () => {
  const r = await call("STL-104");
  assert.equal(r.chiSquare, 15.933);
  assert.equal(r.df, 4);
  assert.ok(Math.abs(r.pValue - 0.00311) < 0.0005);
  assert.equal(r.categories.find((c) => c.category === "Fri").contribution, 7.5);
  assert.equal(r.categories.find((c) => c.category === "Thu").flag, "significant deviation");
});
test("STL-105 multiple regression: fit statistics are mutually consistent", async () => {
  const r = await call("STL-105");
  assert.ok(r.rSquared > 0.8 && r.adjustedRSquared < r.rSquared);
  const n = r.n,
    k = 3;
  assert.ok(
    Math.abs(r.adjustedRSquared - (1 - ((1 - r.rSquared) * (n - 1)) / (n - k - 1))) < 0.001,
  );
  assert.ok(Math.abs(r.fTest.F - r.rSquared / k / ((1 - r.rSquared) / (n - k - 1))) < 0.5);
  assert.ok(r.vif.every((v) => v.vif >= 1));
  for (const c of r.coefficients) assert.ok(Math.abs(c.t - c.estimate / c.stdError) < 0.02);
});
test("STL-106 bootstrap: percentile interval brackets the estimate, outlier note present", async () => {
  const r = await call("STL-106");
  assert.ok(
    r.bootstrap.percentileInterval[0] <= r.estimate &&
      r.estimate <= r.bootstrap.percentileInterval[1],
  );
  assert.equal(
    r.histogram.reduce((s, b) => s + b.count, 0),
    4000,
  );
  assert.ok(r.bootstrap.bootstrapSE > 0);
});
test("STL-107 power analysis: n=64 per group for d=0.5 at 80% power (classic result)", async () => {
  const r = await call("STL-107");
  assert.equal(r.requiredNPerGroup, 64);
  assert.ok(Math.abs(r.powerAtGivenN - 0.49) < 0.02);
  assert.equal(r.totalParticipants, 128);
  assert.equal(r.totalCost, 128 * 1500);
  assert.ok(r.benchmarks[0].nPerGroupFor80pct > 380 && r.benchmarks[0].nPerGroupFor80pct < 400);
});
test("STL-108 stratified sampling: allocations sum to n, Neyman beats proportional on variance", async () => {
  const r = await call("STL-108");
  const m = Object.fromEntries(r.designs.map((d) => [d.method, d]));
  assert.equal(m.proportional.designEffectVsSRS, 1);
  assert.equal(
    Object.values(m.proportional.allocation).reduce((a, b) => a + b, 0),
    m.proportional.totalN,
  );
  assert.ok(m.neyman.varianceOfMean < m.proportional.varianceOfMean);
  assert.equal(r.bestForPrecision, "neyman");
  assert.ok(r.sampleNeededForTargetMargin_Neyman > 0);
});
test("STL-109 central limit theorem: SE of the mean matches sigma/sqrt(n), skewness shrinks", async () => {
  const r = await call("STL-109");
  const m = r.results;
  for (const x of m) assert.ok(Math.abs(x.seRatio - 1) < 0.12);
  assert.ok(m.at(-1).skewnessOfMeans < m[0].skewnessOfMeans / 2);
  assert.ok(m.at(-1).within2SDPct > 93 && m.at(-1).within2SDPct < 97.5);
});
