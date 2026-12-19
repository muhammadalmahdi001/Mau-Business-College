import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
const rejects = async (id, over, re) => {
  await assert.rejects(() => call(id, over), re);
};
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
// ---------------- AILAB ----------------
test("AIL-201 ridge vs lasso: OLS recovered at lambda 0, shrinkage grows with lambda, lasso zeroes noise features", async () => {
  const r = await call("AIL-201");
  const p0 = r.path.find((x) => x.lambda === 0),
    p3 = r.path.find((x) => x.lambda === 3);
  assert.ok(
    Math.abs(p0.ridgeCoef.signal1 - 2.9) < 0.6 && p0.ridgeCoef.signal1 > p0.ridgeCoef.signal2,
  );
  assert.ok(Math.abs(p3.ridgeCoef.signal1) < Math.abs(p0.ridgeCoef.signal1));
  const mid = r.path.find((x) => x.lambda === 0.3);
  assert.ok(mid.lassoZeroed.length >= 2 && !mid.lassoZeroed.includes("signal1"));
  assert.ok(r.lassoSelected.includes("signal1") && r.lassoSelected.includes("signal2"));
  await rejects("AIL-201", { data: [[1, 2]] }, /rows need/);
});
test("AIL-202 perceptron vs Pegasos SVM: convergence, Novikoff bound holds, SVM margin positive and wider", async () => {
  const r = await call("AIL-202");
  assert.equal(r.perceptron.converged, true);
  assert.equal(r.perceptron.boundHolds, true);
  assert.ok(r.perceptron.totalMistakes <= r.perceptron.novikoffMistakeBound);
  assert.ok(r.svmPegasos.accuracyPct >= 97);
  assert.ok(
    r.svmPegasos.geometricMargin > 0 && r.svmPegasos.geometricMargin > r.perceptron.geometricMargin,
  );
  assert.ok(r.svmPegasos.supportVectors >= 2);
});
test("AIL-203 hierarchical clustering: n-1 merges, monotone average-linkage heights, k clusters partition the points", async () => {
  const r = await call("AIL-203");
  assert.equal(r.merges.length, 6);
  for (let k = 1; k < r.merges.length; k++)
    assert.ok(r.merges[k].height >= r.merges[k - 1].height - 1e-9);
  assert.equal(r.clusters.length, 3);
  assert.deepEqual(r.clusters.flat().sort(), ["A", "B", "C", "D", "E", "F", "G"]);
  assert.ok(r.copheneticCorrelation > 0.7 && r.copheneticCorrelation <= 1);
  assert.deepEqual(r.clusters.find((c) => c.includes("A")).sort(), ["A", "B"]);
  const one = await call("AIL-203", { k: 1 });
  assert.equal(one.clusters.length, 1);
  await rejects("AIL-203", { k: 99 }, /k in 1\.\./);
});
test("AIL-204 HMM: Viterbi path Sunny,Rainy,Rainy at 0.01344 and forward likelihood equals brute-force sum over all 8 paths", async () => {
  const r = await call("AIL-204");
  assert.deepEqual(r.viterbiPath, ["Sunny", "Rainy", "Rainy"]);
  near(r.viterbiProbability, 0.01344, 1e-9);
  const S = [0.6, 0.4],
    T = [
      [0.7, 0.3],
      [0.4, 0.6],
    ],
    E = [
      [0.1, 0.4, 0.5],
      [0.6, 0.3, 0.1],
    ],
    O = [0, 1, 2];
  let tot = 0;
  for (let a = 0; a < 2; a++)
    for (let b = 0; b < 2; b++)
      for (let c = 0; c < 2; c++)
        tot += S[a] * E[a][O[0]] * T[a][b] * E[b][O[1]] * T[b][c] * E[c][O[2]];
  near(r.forwardLikelihood, tot, 1e-6);
  for (const p of r.posterior) near(p.Rainy + p.Sunny, 1, 1e-3);
  await rejects("AIL-204", { start: [0.5, 0.6] }, /summing to 1/);
  await rejects("AIL-204", { observations: ["dance"] }, /unknown symbol/);
});
test("AIL-205 BPE: classic first merges es, est, est</w>; tokens shrink with every merge; encoding uses learned rules", async () => {
  const r = await call("AIL-205");
  assert.deepEqual(
    r.mergeHistory.slice(0, 3).map((m) => m.newToken),
    ["es", "est", "est</w>"],
  );
  assert.equal(r.mergeHistory[0].pairFrequency, 9);
  for (let k = 1; k < r.mergeHistory.length; k++)
    assert.ok(r.mergeHistory[k].corpusTokens <= r.mergeHistory[k - 1].corpusTokens);
  assert.ok(r.encoded[0].tokens.includes("est</w>"));
  assert.ok(r.corpusCompressionPct > 30);
  const none = await call("AIL-205", { merges: 1, encodeText: "zzz" });
  assert.ok(none.encoded[0].ids.includes(-1));
});
test("AIL-206 recommender: leave-one-out covers every rating, predictions bounded 1-5, only unseen items recommended", async () => {
  const r = await call("AIL-206");
  assert.equal(r.leaveOneOut.cases, 19);
  assert.ok(r.recommendations.length >= 1);
  const seen = ["Cloud", "Python", "Networks"];
  for (const x of r.recommendations) {
    assert.ok(!seen.includes(x.item));
    assert.ok(x.predictedRating >= 1 && x.predictedRating <= 5);
  }
  assert.ok(r.leaveOneOut.rmseCollaborativeFiltering > 0);
  assert.ok(r.similarityToTarget.every((s) => s.similarity >= -1 && s.similarity <= 1));
  await rejects("AIL-206", { target: "Nobody" }, /including the target/);
});
test("AIL-207 anomaly detection: spikes found by MAD/z-score, EWMA catches the level shift, metrics consistent", async () => {
  const r = await call("AIL-207");
  assert.equal(r.anomaliesLabelled, 4);
  for (const d of Object.values(r.detectors)) {
    assert.ok(d.precision >= 0 && d.precision <= 1 && d.recall >= 0 && d.recall <= 1);
    assert.equal(d.truePositives + d.missed, 4);
  }
  assert.ok(r.detectors.rollingMadZ.recall >= 0.75);
  assert.ok(
    r.levelShift.firstAlarmAfterShift.EWMA >= 0 && r.levelShift.firstAlarmAfterShift.EWMA < 10,
  );
  assert.ok(r.detectors.ewmaControlChart.falseAlarmsPer1000 < 100);
});
test("AIL-208 Q-learning: learns the shortest path, episodes get shorter", async () => {
  const r = await call("AIL-208");
  assert.equal(r.greedyPathReachesGoal, true);
  assert.equal(r.optimalPathLength, 7);
  assert.equal(r.greedyPathLength, r.optimalPathLength);
  assert.equal(r.learnedOptimal, true);
  assert.ok(r.avgStepsLast50Episodes < r.avgStepsFirst50Episodes);
  await rejects("AIL-208", { grid: ["..", ".."] }, /needs S and G/);
});
// ---------------- STATLAB ----------------
test("STL-201 Kruskal-Wallis on 1..9 in three groups: H = 7.2, p = exp(-3.6), epsilon-squared 0.9, Dunn with Bonferroni", async () => {
  const r = await call("STL-201", { groups: { A: [1, 2, 3], B: [4, 5, 6], C: [7, 8, 9] } });
  near(r.H, 7.2, 1e-9);
  near(r.pValue, Math.exp(-3.6), 5e-5);
  assert.equal(r.epsilonSquared, 0.9);
  assert.equal(r.groups.map((g) => g.rankSum).join(), "6,15,24");
  assert.equal(r.dunnPostHoc.length, 3);
  assert.ok(r.dunnPostHoc.find((x) => x.pair === "A vs C").pBonferroni < 0.1);
  const d = await call("STL-201");
  assert.ok(d.tieCorrection < 1);
  await rejects("STL-201", { groups: { A: [1, 1], B: [1, 1] } }, /identical/);
});
test("STL-202 Wilcoxon: five positive differences give W+ = 15 and exact two-sided p = 2/32; sign test; ties use normal approximation", async () => {
  const r = await call("STL-202", { before: [0, 0, 0, 0, 0], after: [1, 2, 3, 4, 5] });
  assert.equal(r.Wplus, 15);
  assert.equal(r.Wminus, 0);
  near(r.pValueTwoSided, 0.0625, 1e-9);
  assert.match(r.method, /exact/);
  assert.equal(r.signTest.pValueTwoSided, 0.0625);
  const d = await call("STL-202");
  assert.equal(d.n, 11);
  assert.equal(d.zeroDifferencesDropped, 1);
  assert.match(d.method, /normal/);
  assert.equal(d.Wplus + d.Wminus, 66);
  assert.ok(d.pValueTwoSided < 0.05);
  await rejects("STL-202", { before: [1, 2, 3], after: [1, 2, 3] }, /n >= 5/);
});
test("STL-203 Kaplan-Meier: survival 0.8, 0.6, 0.4, 0.2, 0; median 3; identical groups give log-rank chi-square 0", async () => {
  const g = { name: "g", times: [1, 2, 3, 4, 5], events: [1, 1, 1, 1, 1] };
  const r = await call("STL-203", { groupA: g, groupB: { ...g, name: "h" } });
  assert.deepEqual(
    r.groupA.table.map((x) => x.survival),
    [0.8, 0.6, 0.4, 0.2, 0],
  );
  assert.equal(r.groupA.medianSurvival, 3);
  near(r.logRank.chiSquare, 0, 1e-9);
  assert.equal(r.logRank.pValue, 1);
  const d = await call("STL-203");
  assert.ok(d.logRank.pValue < 0.05);
  assert.ok(d.logRank.observedEventsA < d.logRank.expectedEventsA);
  assert.ok(d.groupA.medianSurvival > d.groupB.medianSurvival);
  const cens = await call("STL-203", {
    groupA: { name: "c", times: [2, 4, 6, 8], events: [1, 0, 1, 0] },
  });
  assert.deepEqual(
    cens.groupA.table.map((x) => x.survival),
    [0.75, 0.375],
  );
});
test("STL-204 logistic regression: converges, score equations vanish, positive predictor has odds ratio > 1, null model p-value", async () => {
  const r = await call("STL-204");
  assert.equal(r.converged, true);
  for (const s of r.scoreEquationCheck) assert.ok(Math.abs(s) < 1e-4, `score ${s}`);
  const h = r.coefficients.find((c) => c.term === "studyHours");
  assert.ok(
    h.oddsRatio > 1.3 &&
      h.pValue < 0.001 &&
      h.oddsRatioCI95[0] < h.oddsRatio &&
      h.oddsRatioCI95[1] > h.oddsRatio,
  );
  assert.ok(r.lrPValue < 0.001);
  assert.ok(r.mcFaddenR2 > 0.1 && r.mcFaddenR2 < 0.7);
  assert.equal(r.confusion.tp + r.confusion.fp + r.confusion.fn + r.confusion.tn, 200);
  await rejects("STL-204", { data: Array.from({ length: 60 }, () => [1, 1, 1]) }, /only one class/);
});
test("STL-205 Holt-Winters: exact on a periodic series, forecast repeats the pattern, beats naive on seasonal-trend data", async () => {
  const pat = [10, 20, 30, 40],
    y = Array.from({ length: 24 }, (_, t) => pat[t % 4]);
  const r = await call("STL-205", { series: y, seasonLength: 4, horizon: 4 });
  assert.ok(r.oneStepSse < 1e-6);
  assert.deepEqual(
    r.forecast.map((x) => x.value),
    [10, 20, 30, 40],
  );
  assert.equal(
    r.holdout.holtWintersBeatsNaive || r.holdout.maeHoltWinters === r.holdout.maeSeasonalNaive,
    true,
  );
  const t = await call("STL-205", {
    series: Array.from({ length: 36 }, (_, k) => 100 + 2 * k + pat[k % 4]),
    seasonLength: 4,
    horizon: 2,
  });
  assert.ok(t.holdout.maeHoltWinters < t.holdout.maeSeasonalNaive);
  assert.ok(t.forecast[0].value > 100 + 2 * 36);
  await rejects("STL-205", { series: [1, 2, 3, 4, 5], seasonLength: 4 }, /3 seasons/);
});
test("STL-206 Markov: steady state [5/6, 1/6]; gambler's ruin from 2 absorbs at 0 with probability 1/2 in 4 expected steps", async () => {
  const s = await call("STL-206", {
    states: ["a", "b"],
    P: [
      [0.9, 0.1],
      [0.5, 0.5],
    ],
    start: [1, 0],
    steps: 200,
  });
  near(s.steadyState.a, 5 / 6, 1e-4);
  near(s.distributionAfterSteps.distribution.a, 5 / 6, 1e-4);
  assert.equal(s.classification.irreducible, true);
  const r = await call("STL-206");
  assert.deepEqual(r.classification.absorbing, ["0", "4"]);
  assert.equal(r.absorption.expectedStepsToAbsorption["2"], 4);
  assert.equal(r.absorption.absorptionProbability["2"]["0"], 0.5);
  assert.equal(r.absorption.absorptionProbability["1"]["0"], 0.75);
  assert.match(r.steadyState, /no unique/);
  await rejects(
    "STL-206",
    {
      P: [
        [0.5, 0.4],
        [0.5, 0.5],
      ],
      states: ["a", "b"],
      start: [1, 0],
    },
    /sum/,
  );
});
test("STL-207 binomial approximations: Bin(20,0.5) P(X<=8) = 0.251722 and normal-with-continuity is closer than without", async () => {
  const r = await call("STL-207", { n: 20, p: 0.5, k: 8 });
  near(r.atK.exactCdf, 0.251722, 5e-7);
  near(r.atK.exactPmf, 125970 / 1048576, 5e-7);
  assert.ok(
    Math.abs(r.atK.normalWithContinuityCdf - r.atK.exactCdf) <
      Math.abs(r.atK.normalWithoutContinuityCdf - r.atK.exactCdf),
  );
  assert.equal(r.rulesOfThumb.normalOk, true);
  const d = await call("STL-207");
  assert.equal(d.rulesOfThumb.poissonOk, false);
  assert.equal(d.rulesOfThumb.normalOk, false);
  assert.match(d.rulesOfThumb.recommendation, /exact/);
  assert.ok(d.maxAbsCdfError.poisson < 0.05);
  assert.equal((await call("STL-207", { n: 100, p: 0.02, k: 3 })).rulesOfThumb.poissonOk, true);
  const sk = await call("STL-207", { n: 10, p: 0.02, k: 0 });
  assert.match(sk.rulesOfThumb.recommendation, /exact/);
});
