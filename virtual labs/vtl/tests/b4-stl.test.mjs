// Batch 4: dedicated tests for batch-1 STATLAB features that had none. The reference maths below is written independently of core/stats.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);
const sum = (a) => a.reduce((s, v) => s + v, 0),
  mean = (a) => sum(a) / a.length,
  srt = (a) => [...a].sort((x, y) => x - y);
const q7 = (a, p) => {
  const s = srt(a),
    h = (s.length - 1) * p,
    lo = Math.floor(h);
  return s[lo] + (h - lo) * ((s[lo + 1] ?? s[lo]) - s[lo]);
};
const ss = (a) => {
    const m = mean(a);
    return sum(a.map((v) => (v - m) ** 2));
  },
  svar = (a) => ss(a) / (a.length - 1);
const ranks = (a) => {
  const o = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]),
    r = Array(a.length);
  for (let i = 0; i < o.length; ) {
    let j = i;
    while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++;
    for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return r;
};
const corr = (x, y) => {
  const mx = mean(x),
    my = mean(y);
  return sum(x.map((v, i) => (v - mx) * (y[i] - my))) / Math.sqrt(ss(x) * ss(y));
};
// regularised incomplete beta by continued fraction (Numerical Recipes) -> Student t and F tails
const lg = (x) => {
  const c = [
    76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155,
    0.1208650973866179e-2, -0.5395239384953e-5,
  ];
  let y = x,
    t = x + 5.5;
  t -= (x + 0.5) * Math.log(t);
  let s = 1.000000000190015;
  for (const k of c) s += k / ++y;
  return -t + Math.log((2.5066282746310005 * s) / x);
};
const bcf = (a, b, x) => {
  let qab = a + b,
    qap = a + 1,
    qam = a - 1,
    c = 1,
    d = 1 - (qab * x) / qap;
  d = 1 / (Math.abs(d) < 1e-30 ? 1e-30 : d);
  let h = d;
  for (let m = 1; m <= 300; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    d = 1 / (Math.abs(d) < 1e-30 ? 1e-30 : d);
    c = 1 + aa / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    d = 1 / (Math.abs(d) < 1e-30 ? 1e-30 : d);
    c = 1 + aa / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 3e-12) break;
  }
  return h;
};
const ib = (a, b, x) => {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(lg(a + b) - lg(a) - lg(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (bt * bcf(a, b, x)) / a : 1 - (bt * bcf(b, a, 1 - x)) / b;
};
const tTwoTail = (t, df) => ib(df / 2, 0.5, df / (df + t * t));

test("STL-005 frequency table: classes partition the data, counts re-binned independently, grouped mean = Σf·mid/n", async () => {
  const data = [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 25, 14];
  for (const classes of [0, 4, 6]) {
    const r = await call("STL-005", { data, classes });
    const lim = r.table.map((t) => t.class.split("-").map(Number));
    assert.equal(r.n, 15);
    assert.equal(r.range, 14);
    assert.equal(sum(r.table.map((t) => t.frequency)), 15);
    assert.equal(r.table.at(-1).cumulative, 15);
    near(sum(r.table.map((t) => t.relative)), 1, 0.01);
    assert.equal(r.checkSum, true);
    r.table.forEach((t, k) => {
      assert.equal(t.frequency, data.filter((v) => v >= lim[k][0] && v <= lim[k][1]).length);
      near(t.midpoint, (lim[k][0] + lim[k][1]) / 2, 1e-9);
      if (k) assert.equal(lim[k][0], lim[k - 1][1] + 1);
      assert.equal(t.cumulative, sum(r.table.slice(0, k + 1).map((x) => x.frequency)));
    });
    near(r.groupedMean, sum(r.table.map((t) => t.frequency * t.midpoint)) / 15, 0.06);
    assert.equal(r.modalClass, r.table.reduce((a, b) => (b.frequency > a.frequency ? b : a)).class);
    assert.ok(lim[0][0] <= 11 && lim.at(-1)[1] >= 25);
  }
  assert.equal((await call("STL-005", { data, classes: 0 })).classCount, 5); // Sturges: 1 + 3.322·log10(15) = 4.9 -> 5
});

test("STL-006 central tendency: mean/median/mode/trimmed/geometric/harmonic/weighted equal textbook formulas", async () => {
  const d = [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 95],
    r = await call("STL-006"),
    s = srt(d);
  near(r.mean, mean(d), 0.001);
  near(r.median, (s[6] + s[7]) / 2, 0.001);
  assert.deepEqual(r.modes, [15]);
  near(r.trimmedMean10, mean(s.slice(1, -1)), 0.001);
  near(r.geometricMean, Math.exp(mean(d.map(Math.log))), 0.001);
  near(r.harmonicMean, d.length / sum(d.map((v) => 1 / v)), 0.001);
  const m2 = ss(d) / d.length,
    m3 = sum(d.map((v) => (v - mean(d)) ** 3)) / d.length,
    g1 = m3 / m2 ** 1.5,
    G1 = (g1 * Math.sqrt(d.length * (d.length - 1))) / (d.length - 2);
  assert.ok(
    Math.abs(r.skewness - g1) < 0.002 || Math.abs(r.skewness - G1) < 0.002,
    `skew ${r.skewness} vs ${g1}/${G1}`,
  );
  assert.match(r.shape, /right-skewed/);
  assert.match(r.recommendation, /median/);
  const w = await call("STL-006", { data: [2, 4, 4, 10], weights: [1, 1, 1, 3] });
  near(w.weightedMean, (2 + 4 + 4 + 30) / 6, 0.001);
  assert.deepEqual(w.modes, [4]);
  const bi = await call("STL-006", { data: [1, 1, 2, 2, 3] });
  assert.deepEqual(bi.modes, [1, 2]);
});

test("STL-007 dispersion: sums of squares, sample/population variance & SD, CV, MAD, IQR and SE equal hand formulas", async () => {
  const d = [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 25, 14],
    r = await call("STL-007"),
    m = mean(d),
    n = d.length;
  near(r.mean, m, 0.001);
  near(r.steps.sumOfSquares, ss(d), 0.01);
  near(r.sampleVariance, ss(d) / (n - 1), 0.0001);
  near(r.populationVariance, ss(d) / n, 0.0001);
  near(r.sampleSd, Math.sqrt(ss(d) / (n - 1)), 0.0001);
  near(r.populationSd, Math.sqrt(ss(d) / n), 0.0001);
  assert.equal(r.range, 14);
  near(r.iqr, q7(d, 0.75) - q7(d, 0.25), 0.001);
  near(r.coefficientOfVariationPct, (Math.sqrt(ss(d) / (n - 1)) / m) * 100, 0.01);
  near(r.meanAbsoluteDeviation, mean(d.map((v) => Math.abs(v - m))), 0.001);
  const med = q7(d, 0.5);
  near(
    r.medianAbsoluteDeviation,
    q7(
      d.map((v) => Math.abs(v - med)),
      0.5,
    ),
    0.001,
  );
  near(r.standardError, Math.sqrt(ss(d) / (n - 1)) / Math.sqrt(n), 0.0001);
  assert.deepEqual(
    r.steps.deviations,
    d.map((v) => +(v - m).toFixed(1)),
  );
  const k = await call("STL-007", { data: [2, 4, 4, 4, 5, 5, 7, 9] });
  assert.equal(k.populationSd, 2);
  assert.equal(k.mean, 5); // classic textbook set: population SD exactly 2
});

test("STL-008 five-number summary: R-7 quartiles, Tukey fences, outliers, whiskers and any percentile", async () => {
  const d = [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 45],
    r = await call("STL-008"),
    s = srt(d),
    q1 = q7(d, 0.25),
    q3 = q7(d, 0.75),
    iqr = q3 - q1;
  assert.deepEqual([r.fiveNumber.min, r.fiveNumber.max], [11, 45]);
  near(r.fiveNumber.q1, q1, 0.001);
  near(r.fiveNumber.median, q7(d, 0.5), 0.001);
  near(r.fiveNumber.q3, q3, 0.001);
  near(r.iqr, iqr, 0.001);
  near(r.fences.lower, q1 - 1.5 * iqr, 0.001);
  near(r.fences.upper, q3 + 1.5 * iqr, 0.001);
  assert.deepEqual(
    r.outliers,
    d.filter((v) => v < q1 - 1.5 * iqr || v > q3 + 1.5 * iqr),
  );
  assert.deepEqual(r.whiskers, [s[0], Math.max(...d.filter((v) => v <= q3 + 1.5 * iqr))]);
  for (const p of [10, 50, 90, 99])
    near((await call("STL-008", { percentile: p })).percentile.value, q7(d, p / 100), 0.001);
  assert.equal(typeof r.boxplot, "string");
  assert.deepEqual((await call("STL-008", { data: [1, 2, 3, 4, 5, 6, 7, 8] })).outliers, []);
});

test("STL-016 correlation: Pearson r, Spearman rho (average ranks) and both p-values equal independent computation", async () => {
  const x = [2, 4, 5, 7, 8, 10, 11, 13, 15, 40],
    y = [10, 14, 15, 20, 22, 26, 27, 33, 36, 30],
    r = await call("STL-016"),
    n = 10;
  const pr = corr(x, y),
    sr = corr(ranks(x), ranks(y)),
    p = (c) => tTwoTail((c * Math.sqrt(n - 2)) / Math.sqrt(1 - c * c), n - 2);
  near(r.pearson.r, pr, 0.0002);
  near(r.pearson.rSquared, pr * pr, 0.0002);
  near(r.pearson.p, p(pr), 0.0005);
  near(r.spearman.rho, sr, 0.0002);
  near(r.spearman.p, p(sr), 0.0005);
  assert.match(r.pearson.strength, /moderate positive/);
  assert.match(r.spearman.strength, /strong positive/);
  assert.ok(r.outlierWarning);
  const perfect = await call("STL-016", { x: [1, 2, 3, 4, 5], y: [2, 4, 6, 8, 10] });
  near(perfect.pearson.r, 1, 1e-9);
  near(perfect.spearman.rho, 1, 1e-9);
  const neg = await call("STL-016", { x: [1, 2, 3, 4, 5, 6], y: [12, 10, 9, 6, 4, 1] });
  assert.ok(neg.pearson.r < -0.95);
  assert.match(neg.pearson.strength, /negative/);
  await assert.rejects(() => call("STL-016", { x: [1, 2, 3], y: [1, 2] }));
});

test("STL-019 decomposition: centred moving average, seasonal indices (sum 0), deseasonalised trend line and forecast re-derived", async () => {
  const y = [20, 32, 41, 24, 23, 36, 46, 27, 26, 40, 50, 30, 29, 43, 55, 33],
    P = 4,
    r = await call("STL-019", { series: y, period: P, forecastAhead: 4 });
  const tr = y.map((_, i) =>
    i < 2 || i > y.length - 3
      ? null
      : (0.5 * y[i - 2] + y[i - 1] + y[i] + y[i + 1] + 0.5 * y[i + 2]) / 4,
  );
  r.trendMA.forEach((v, i) => (tr[i] === null ? assert.equal(v, null) : near(v, tr[i], 0.006)));
  const raw = Array.from({ length: P }, (_, k) =>
      mean(
        y
          .map((v, i) => (i % P === k && tr[i] !== null ? v - tr[i] : null))
          .filter((v) => v !== null),
      ),
    ),
    adj = mean(raw),
    si = raw.map((v) => v - adj);
  r.seasonalIndices.forEach((s, k) => near(s.index, si[k], 0.002));
  near(sum(si), 0, 1e-9);
  assert.equal(r.seasonalIndicesSumToZero, true);
  const des = y.map((v, i) => v - si[i % P]);
  r.deseasonalised.forEach((v, i) => near(v, des[i], 0.006));
  const t = y.map((_, i) => i + 1),
    mt = mean(t),
    md = mean(des),
    b = sum(t.map((v, i) => (v - mt) * (des[i] - md))) / ss(t),
    a = md - b * mt;
  r.forecast.forEach((f, k) => near(f.forecast, a + b * (17 + k) + si[(16 + k) % P], 0.02));
  assert.deepEqual(
    r.forecast.map((f) => f.t),
    [17, 18, 19, 20],
  );
  const flat = await call("STL-019", {
    series: [5, 9, 5, 9, 5, 9, 5, 9],
    period: 2,
    forecastAhead: 2,
  });
  near(flat.forecast[0].forecast, 5, 0.01);
  near(flat.forecast[1].forecast, 9, 0.01); // pure seasonality, no trend
});

test("STL-020 index numbers: Laspeyres, Paasche, Fisher, simple aggregate, relatives and deflated value equal the formulas", async () => {
  const it = [
      { name: "Maize flour", p0: 120, q0: 10, p1: 150, q1: 9 },
      { name: "Cooking oil", p0: 300, q0: 3, p1: 380, q1: 3 },
      { name: "Sugar", p0: 140, q0: 5, p1: 160, q1: 6 },
    ],
    r = await call("STL-020");
  const L = (sum(it.map((x) => x.p1 * x.q0)) / sum(it.map((x) => x.p0 * x.q0))) * 100,
    P = (sum(it.map((x) => x.p1 * x.q1)) / sum(it.map((x) => x.p0 * x.q1))) * 100;
  near(r.laspeyres, L, 0.006);
  near(r.paasche, P, 0.006);
  near(r.fisher, Math.sqrt(L * P), 0.006);
  near(r.simpleAggregate, (sum(it.map((x) => x.p1)) / sum(it.map((x) => x.p0))) * 100, 0.006);
  near(r.meanPriceRelatives, mean(it.map((x) => (x.p1 / x.p0) * 100)), 0.006);
  near(
    r.laspeyresQuantity,
    (sum(it.map((x) => x.q1 * x.p0)) / sum(it.map((x) => x.q0 * x.p0))) * 100,
    0.006,
  );
  near(r.inflationPctLaspeyres, L - 100, 0.006);
  near(r.realValueInBasePrices, 50000 / (L / 100), 0.02);
  assert.deepEqual(
    r.priceRelatives.map((x) => x.relative),
    it.map((x) => +((x.p1 / x.p0) * 100).toFixed(1)),
  );
  const same = await call("STL-020", {
    items: [{ name: "a", p0: 10, q0: 2, p1: 10, q1: 5 }],
    nominalValue: 100,
  });
  assert.equal(same.laspeyres, 100);
  assert.equal(same.paasche, 100);
  assert.equal(same.realValueInBasePrices, 100);
  const two = await call("STL-020", {
    items: [
      { name: "a", p0: 10, q0: 1, p1: 20, q1: 1 },
      { name: "b", p0: 10, q0: 1, p1: 10, q1: 1 },
    ],
    nominalValue: 150,
  });
  assert.equal(two.laspeyres, 150);
  assert.equal(two.realValueInBasePrices, 100);
});

test("STL-021 forecast comparison: naive/MA/SES errors re-derived, ranking by RMSE, next-period forecast refit on the full series", async () => {
  const y = [
      112, 118, 132, 129, 121, 135, 148, 148, 136, 119, 104, 118, 115, 126, 141, 135, 125, 149, 170,
      170,
    ],
    h = 4,
    tr = y.slice(0, -h),
    te = y.slice(-h),
    r = await call("STL-021");
  const err = (fc) => ({
    MAE: mean(te.map((v, k) => Math.abs(v - fc[k]))),
    RMSE: Math.sqrt(mean(te.map((v, k) => (v - fc[k]) ** 2))),
    MAPE: mean(te.map((v, k) => Math.abs((v - fc[k]) / v))) * 100,
  });
  const by = (re) => r.ranking.find((m) => re.test(m.method));
  const nv = by(/Naive/),
    ma = by(/Moving/),
    se = by(/SES/);
  assert.deepEqual(nv.forecast, Array(h).fill(tr.at(-1)));
  near(nv.MAE, err(Array(h).fill(tr.at(-1))).MAE, 0.001);
  near(nv.RMSE, err(Array(h).fill(tr.at(-1))).RMSE, 0.001);
  near(nv.MAPE, err(Array(h).fill(tr.at(-1))).MAPE, 0.01);
  const mf = mean(tr.slice(-3));
  near(ma.forecast[0], mf, 0.05);
  near(ma.RMSE, err(Array(h).fill(mf)).RMSE, 0.001);
  const al = +se.method.match(/alpha=([\d.]+)/)[1];
  let l = tr[0];
  for (const v of tr.slice(1)) l = al * v + (1 - al) * l;
  near(se.forecast[0], l, 0.06);
  near(se.RMSE, err(Array(h).fill(l)).RMSE, 0.002);
  const rm = r.ranking.map((m) => m.RMSE);
  assert.deepEqual(rm, srt(rm));
  assert.equal(r.recommended, r.ranking[0].method);
  assert.deepEqual(r.holdoutActual, te);
  assert.ok(
    r.ranking.every((m) => !/\d{6,}/.test(m.method)),
    "parameter labels are rounded",
  );
  const lin = await call("STL-021", {
    series: [10, 12, 14, 16, 18, 20, 22, 24],
    holdout: 2,
    window: 2,
  });
  assert.match(lin.recommended, /Holt/);
  assert.equal(lin.nextPeriodForecast, 26); // regression: forecast for the NEXT period, not the last observed one
  const naiveNext = await call("STL-021", {
    series: [5, 5, 5, 5, 5, 5, 5, 5],
    holdout: 2,
    window: 2,
  });
  assert.equal(naiveNext.nextPeriodForecast, 5);
  await assert.rejects(() => call("STL-021", { series: [1, 2, 3], holdout: 2 }), /too short/);
});

test("STL-025 outliers: IQR/z/MAD flags match independent rules, with/without statistics recomputed", async () => {
  const d = [52, 55, 49, 61, 58, 53, 50, 57, 54, 148, 51, 56, 12],
    r = await call("STL-025"),
    m = mean(d),
    sd = Math.sqrt(svar(d)),
    q1 = q7(d, 0.25),
    q3 = q7(d, 0.75),
    iqr = q3 - q1,
    med = q7(d, 0.5),
    mad = q7(
      d.map((v) => Math.abs(v - med)),
      0.5,
    );
  const idx = d
    .map((v, i) => i)
    .filter(
      (i) =>
        d[i] < q1 - 1.5 * iqr ||
        d[i] > q3 + 1.5 * iqr ||
        Math.abs((d[i] - m) / sd) > 3 ||
        Math.abs((0.6745 * (d[i] - med)) / mad) > 3.5,
    );
  assert.deepEqual(
    r.flagged.map((f) => f.index),
    idx,
  );
  assert.deepEqual(idx, [9, 12]);
  const f9 = r.flagged.find((f) => f.index === 9);
  near(f9.z, (148 - m) / sd, 0.006);
  near(f9.robustZ, (0.6745 * (148 - med)) / mad, 0.02);
  assert.equal(f9.zFlag, true);
  assert.equal(r.flagged.find((f) => f.index === 12).zFlag, false); // masking: z misses the low value, MAD does not
  const kept = d.filter((_, i) => !idx.includes(i));
  near(r.withOutliers.mean, m, 0.006);
  near(r.withOutliers.sd, sd, 0.006);
  near(r.withOutliers.median, med, 0.006);
  near(r.withoutOutliers.mean, mean(kept), 0.006);
  near(r.withoutOutliers.sd, Math.sqrt(svar(kept)), 0.006);
  near(r.meanShift, mean(kept) - m, 0.006);
  const clean = await call("STL-025", { data: [10, 11, 10, 12, 11, 10, 11, 12, 10, 11] });
  assert.deepEqual(clean.flagged, []);
});

test("STL-026 assumption checks: skewness/kurtosis/Jarque-Bera/p, F-test and Durbin-Watson equal independent computation", async () => {
  const s1 = [78, 82, 69, 91, 85, 74, 88, 80, 77, 84, 79, 83],
    s2 = [70, 75, 66, 80, 72, 68, 79, 71, 65, 74, 120, 40],
    r = await call("STL-026");
  for (const [d, o] of [
    [s1, r.sample1],
    [s2, r.sample2],
  ]) {
    const n = d.length,
      m = mean(d),
      m2 = ss(d) / n,
      S = sum(d.map((v) => (v - m) ** 3)) / n / m2 ** 1.5,
      K = sum(d.map((v) => (v - m) ** 4)) / n / m2 ** 2 - 3,
      JB = (n / 6) * (S * S + (K * K) / 4),
      dw = sum(d.slice(1).map((v, i) => (v - d[i]) ** 2)) / ss(d);
    near(o.skewness, S, 0.002);
    near(o.excessKurtosis, K, 0.002);
    near(o.jarqueBera, JB, 0.002);
    near(o.normalityP, Math.exp(-JB / 2), 0.0006);
    near(o.durbinWatson, dw, 0.006);
    assert.equal(o.normalAt05, Math.exp(-JB / 2) > 0.05);
  }
  const F = svar(s1) / svar(s2),
    a = ib(11 / 2, 11 / 2, (11 * F) / (11 * F + 11)),
    p = 2 * Math.min(a, 1 - a);
  near(r.equalVariance.F, F, 0.001);
  near(r.equalVariance.p, p, 0.0006);
  assert.equal(r.equalVariance.equalAt05, p > 0.05);
  assert.match(r.recommendation, /Welch/);
  const eq = await call("STL-026", { sample1: s1, sample2: s1.map((v) => v + 5) });
  near(eq.equalVariance.F, 1, 1e-9);
  assert.equal(eq.equalVariance.equalAt05, true);
  const trend = await call("STL-026", {
    sample1: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    sample2: s1,
  });
  assert.ok(trend.sample1.durbinWatson < 1);
  assert.match(trend.sample1.independence, /positive/);
});
