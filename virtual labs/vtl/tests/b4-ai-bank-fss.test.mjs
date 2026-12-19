// Batch 4: dedicated tests for batch-1 features that had none. Each asserts against an independent re-computation (own arithmetic, not the service's output).
import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} !~ ${b}`);
const pmt = (P, annualPct, n) => {
  const r = annualPct / 1200;
  return r === 0 ? P / n : (P * r) / (1 - (1 + r) ** -n);
};
const pv = (pay, annualPct, n) => {
  const r = annualPct / 1200;
  return (pay * (1 - (1 + r) ** -n)) / r;
};

test("AIL-004 imputation fills with the hand-computed mean/mode, drop removes rows, SD shrinks", async () => {
  const csv = "n,c\n10,a\n20,a\n,b\n30,\n40,a";
  const r = await call("AIL-004", { csv, numericStrategy: "mean", categoricalStrategy: "mode" });
  assert.equal(r.cleanedCsv, "n,c\n10,a\n20,a\n25,b\n30,a\n40,a"); // mean(10,20,30,40)=25; mode of a,a,b,a = a
  assert.deepEqual(
    r.profile.map((p) => [p.name, p.missing]),
    [
      ["n", 1],
      ["c", 1],
    ],
  );
  const n = r.actions.find((a) => a.column === "n");
  assert.equal(n.fillValue, 25);
  const sdBefore = Math.sqrt([10, 20, 30, 40].reduce((s, v) => s + (v - 25) ** 2, 0) / 3);
  near(n.sdBefore, sdBefore, 0.01);
  const sdAfter = Math.sqrt([10, 20, 30, 40, 25].reduce((s, v) => s + (v - 25) ** 2, 0) / 4);
  near(n.sdAfter, sdAfter, 0.01);
  assert.ok(n.sdAfter < n.sdBefore);
  const d = await call("AIL-004", { csv, numericStrategy: "drop", categoricalStrategy: "drop" });
  assert.equal(d.rowsAfter, 3);
  await assert.rejects(
    () => call("AIL-004", { csv, numericStrategy: "banana" }),
    /numericStrategy/,
  );
});

test("AIL-009 k-NN: metrics re-derived from the confusion matrix; separable data beats the baseline; seed reproducible", async () => {
  const r = await call("AIL-009");
  const cm = r.confusionMatrix.rowsActual_colsPredicted,
    cls = Object.keys(cm);
  const total = cls.flatMap((a) => cls.map((p) => cm[a][p])).reduce((s, v) => s + v, 0);
  assert.equal(total, r.testSize);
  assert.equal(r.trainSize + r.testSize, 16);
  near(r.accuracy, cls.reduce((s, c) => s + cm[c][c], 0) / total, 0.001);
  const f1 = cls.map((c) => {
    const tp = cm[c][c],
      fp = cls.reduce((s, a) => s + (a === c ? 0 : cm[a][c]), 0),
      fn = cls.reduce((s, p) => s + (p === c ? 0 : cm[c][p]), 0);
    return tp ? (2 * tp) / (2 * tp + fp + fn) : 0;
  });
  near(r.macroF1, f1.reduce((s, v) => s + v, 0) / f1.length, 0.001);
  assert.equal(r.beatsBaseline, r.accuracy > r.baselineAccuracy);
  const again = await call("AIL-009");
  assert.deepEqual(again.confusionMatrix, r.confusionMatrix);
  const rows = ["x,label"];
  for (let i = 0; i < 20; i++) rows.push(`${i < 10 ? i : i + 100},${i < 10 ? "lo" : "hi"}`);
  const sep = await call("AIL-009", {
    csv: rows.join("\n"),
    target: "label",
    k: 3,
    testPct: 30,
    seed: "3",
  });
  assert.equal(sep.accuracy, 1);
});

test("AIL-013 polynomial fits: train error never rises with degree, gap = test - train, best = lowest test error", async () => {
  const r = await call("AIL-013", { maxDegree: 5 });
  const res = r.results;
  for (let i = 1; i < res.length; i++)
    assert.ok(
      res[i].trainMSE <= res[i - 1].trainMSE + 1e-4,
      `train MSE rose at degree ${res[i].degree}`,
    );
  for (const x of res) near(x.gap, x.testMSE - x.trainMSE, 0.0002);
  const best = res.reduce((a, b) => (b.testMSE < a.testMSE ? b : a));
  assert.match(res.find((x) => x.degree === best.degree).diagnosis, /best/);
  assert.equal(res.length, 5);
  assert.equal(r.trainSize + r.testSize, 24);
  const clean = await call("AIL-013", { noise: 0.001, maxDegree: 4 });
  assert.ok(clean.results.some((x) => x.trainMSE < 1e-3));
});

test("AIL-025 fairness metrics equal an independent recount; four-fifths rule flips on equal selection", async () => {
  const mk = (g, rows) => rows.map(([y, pred]) => ({ group: g, y, pred }));
  const A = mk("A", [
    [1, 1],
    [1, 1],
    [1, 0],
    [0, 1],
    [0, 0],
    [0, 0],
    [1, 1],
    [0, 0],
    [0, 0],
    [1, 1],
  ]);
  const B = mk("B", [
    [1, 0],
    [1, 0],
    [1, 1],
    [0, 0],
    [0, 0],
    [0, 0],
    [1, 0],
    [0, 1],
    [0, 0],
    [0, 0],
  ]);
  const r = await call("AIL-025", { records: [...A, ...B] });
  const stat = (rs) => {
    const n = rs.length,
      tp = rs.filter((x) => x.y && x.pred).length,
      pos = rs.filter((x) => x.y).length,
      fp = rs.filter((x) => !x.y && x.pred).length,
      neg = n - pos;
    return {
      acc: rs.filter((x) => x.y === x.pred).length / n,
      sel: rs.filter((x) => x.pred).length / n,
      tpr: tp / pos,
      fpr: fp / neg,
    };
  };
  const a = stat(A),
    b = stat(B);
  near(r.groups.A.accuracy, a.acc, 0.001);
  near(r.groups.B.selectionRate, b.sel, 0.001);
  near(r.groups.A.tpr, a.tpr, 0.001);
  near(r.groups.B.fpr, b.fpr, 0.001);
  near(r.demographicParityGap, Math.abs(a.sel - b.sel), 0.001);
  near(r.equalOpportunityGap, Math.abs(a.tpr - b.tpr), 0.001);
  near(r.disparateImpactRatio, Math.min(a.sel, b.sel) / Math.max(a.sel, b.sel), 0.001);
  assert.equal(r.fourFifthsRulePass, false);
  const fair = await call("AIL-025", { records: [...A, ...A.map((x) => ({ ...x, group: "B" }))] });
  assert.equal(fair.demographicParityGap, 0);
  assert.equal(fair.fourFifthsRulePass, true);
});

test("BNK-008 till count: denomination arithmetic, expected cash, variance and tolerance classes", async () => {
  const r = await call("BNK-008", {
    counts: { 1000: 2, 500: 3, 50: 4 },
    openingFloat: 1000,
    cashIn: 3000,
    cashOut: 500,
    tolerance: 50,
  });
  assert.equal(r.counted, 2 * 1000 + 3 * 500 + 4 * 50);
  assert.equal(r.expected, 1000 + 3000 - 500);
  assert.equal(r.variance, 3700 - 3500);
  assert.match(r.status, /OVER|SHORT/i);
  const bal = await call("BNK-008", {
    counts: { 1000: 3, 500: 1 },
    openingFloat: 1000,
    cashIn: 3000,
    cashOut: 500,
    tolerance: 50,
  });
  assert.equal(bal.variance, 0);
  assert.match(bal.status, /BALANCED|OK|WITHIN/i);
  const within = await call("BNK-008", {
    counts: { 1000: 3, 500: 1, 20: 1 },
    openingFloat: 1000,
    cashIn: 3000,
    cashOut: 500,
    tolerance: 50,
  });
  assert.equal(within.variance, 20);
  assert.doesNotMatch(within.status, /SHORT/i);
  const trans = await call("BNK-008", {
    counts: { 1000: 3, 500: 1, 100: 0, 10: 9 },
    openingFloat: 1000,
    cashIn: 3000,
    cashOut: 500,
    tolerance: 0,
  });
  assert.equal(trans.variance, 90);
  assert.ok(trans.investigationHints.length >= 1); // 90 divisible by 9 => transposition suspect
});

test("BNK-014 scorecard: factor points sum to the score, DTI is debt/income, better applicants never score lower", async () => {
  const base = {
    monthsEmployed: 30,
    monthlyIncome: 85000,
    existingDebtPayments: 12000,
    missedPayments12m: 1,
    accountAgeMonths: 40,
    savingsBalance: 60000,
  };
  const r = await call("BNK-014", { applicant: base });
  assert.equal(
    r.factors.reduce((s, f) => s + f.pts, 0),
    r.score,
  );
  near(r.debtToIncomePct, (12000 / 85000) * 100, 0.06);
  assert.equal(r.maxScore, 480);
  const better = await call("BNK-014", {
    applicant: {
      ...base,
      monthsEmployed: 90,
      missedPayments12m: 0,
      savingsBalance: 400000,
      existingDebtPayments: 2000,
    },
  });
  assert.ok(better.score >= r.score);
  const worse = await call("BNK-014", {
    applicant: {
      ...base,
      monthsEmployed: 2,
      missedPayments12m: 6,
      savingsBalance: 0,
      existingDebtPayments: 60000,
    },
  });
  assert.ok(worse.score < r.score);
  assert.doesNotMatch(worse.decision, /^APPROVE/);
});

test("BNK-015 loan affordability: PMT, DSR, stressed PMT and max loan match closed forms", async () => {
  const r = await call("BNK-015");
  const pay = pmt(600000, 14, 36);
  near(r.instalment, pay, 0.01);
  near(r.stressedInstalment, pmt(600000, 17, 36), 0.01);
  near(r.debtServiceRatioPct, ((10000 + pay) / 90000) * 100, 0.06);
  near(r.disposableAfterLoan, 90000 - 35000 - 10000 - pay, 0.01);
  near(r.totalRepayable, pay * 36, 0.05);
  near(r.totalInterest, pay * 36 - 600000, 0.05);
  near(r.maxAffordableLoan, pv(0.4 * 90000 - 10000, 14, 36), 1);
  const big = await call("BNK-015", { loanAmount: 3000000 });
  assert.doesNotMatch(big.recommendation, /^APPROVE within/);
  assert.ok(big.reasons.length >= 1);
});

test("BNK-021 FX: cross via USD, spread both ways, round-trip loss and triangle arbitrage", async () => {
  const r = await call("BNK-021");
  const mid = 129.2 / 0.92;
  near(r.midCrossRate, mid, 1e-5);
  near(r.bankBuysFromCustomerAt, mid * (1 - 0.015 / 2), 1e-4);
  near(r.bankSellsToCustomerAt, mid * (1 + 0.015 / 2), 1e-4);
  near(r.customerSellsAmount.spreadCost, 1000 * mid - 1000 * mid * (1 - 0.0075), 0.02);
  near(r.roundTripLossPct, (1 - (1 - 0.0075) / (1 + 0.0075)) * 100, 0.01);
  near(r.triangleArbitrage.differencePct, (Math.abs(140.9 - mid) / mid) * 100, 0.002);
  const arb = await call("BNK-021", { quotedCross: 150 });
  assert.doesNotMatch(arb.triangleArbitrage.opportunity, /^No/);
});

test("BNK-022 interest: day counts, simple and compound interest and EAR by the three conventions", async () => {
  const r = await call("BNK-022");
  const days = (Date.UTC(2026, 8, 30) - Date.UTC(2026, 0, 15)) / 864e5;
  assert.equal(days, 258);
  const [a365, a360, t360] = r.conventions;
  assert.equal(a365.days, 258);
  assert.equal(t360.days, (9 - 1) * 30 + (30 - 15));
  near(a365.simpleInterest, (500000 * 0.09 * 258) / 365, 0.01);
  near(a360.simpleInterest, (500000 * 0.09 * 258) / 360, 0.01);
  near(t360.simpleInterest, (500000 * 0.09 * 255) / 360, 0.01);
  near(a365.compoundInterest, 500000 * ((1 + 0.09 / 4) ** (4 * (258 / 365)) - 1), 0.05);
  near(r.effectiveAnnualRatePct, ((1 + 0.09 / 4) ** 4 - 1) * 100, 0.001);
});

test("BNK-023 financial ratios equal hand formulas; weak ratios are flagged", async () => {
  const bs = {
      currentAssets: 200,
      inventory: 120,
      cash: 20,
      totalAssets: 800,
      currentLiabilities: 400,
      totalLiabilities: 600,
      equity: 200,
    },
    is = { revenue: 1000, cogs: 800, operatingProfit: 60, interest: 30, netProfit: 20 };
  const r = await call("BNK-023", { bs, is });
  const v = Object.fromEntries(r.ratios.map((x) => [x.ratio, x.value]));
  near(v["Current ratio"], 0.5);
  near(v["Quick ratio"], 0.2);
  near(v["Cash ratio"], 0.05);
  near(v["Debt-to-equity"], 3);
  near(v["Gross margin %"], 20);
  near(v["Net margin %"], 2);
  near(v["Return on equity %"], 10);
  near(v["Return on assets %"], 2.5);
  near(v["Interest cover (x)"], 2);
  near(v["Asset turnover (x)"], 1.25);
  assert.ok(r.weak.length >= 3);
  assert.match(r.ratios.find((x) => x.ratio === "Current ratio").rating, /weak|poor|low/i);
});

test("FSS-013 APR: instalment is PMT+fee, APR is the IRR of the real cash flows, checklist gaps listed", async () => {
  const r = await call("FSS-013");
  const pay = pmt(200000, 10, 12) + 150;
  near(r.monthlyPayment, pay, 0.01);
  assert.equal(r.amountActuallyReceived, 195000);
  let lo = 0,
    hi = 0.2;
  for (let k = 0; k < 200; k++) {
    const m = (lo + hi) / 2,
      npv = 195000 - pay * ((1 - (1 + m) ** -12) / m);
    npv > 0 ? (hi = m) : (lo = m);
  }
  const irr = (lo + hi) / 2;
  const apr = r.effectiveAprPct,
    ok = Math.abs(apr - ((1 + irr) ** 12 - 1) * 100) < 0.05 || Math.abs(apr - irr * 1200) < 0.05;
  assert.ok(ok, `APR ${apr} vs monthly IRR ${irr}`);
  near(r.totalRepayable, pay * 12 + 5000, 0.05);
  near(r.totalCostOfCredit, pay * 12 + 5000 - 200000, 0.05);
  assert.ok(r.effectiveAprPct > 10);
  assert.deepEqual(r.disclosureChecklist.missing.sort(), [
    "allFees",
    "apr",
    "coolingOffRight",
    "defaultConsequences",
    "repaymentSchedule",
  ]);
  assert.equal(r.disclosureChecklist.compliant, false);
  const all = await call("FSS-013", {
    disclosed: [
      "nominalRate",
      "apr",
      "totalRepayable",
      "allFees",
      "repaymentSchedule",
      "coolingOffRight",
      "defaultConsequences",
    ],
  });
  assert.equal(all.disclosureChecklist.compliant, true);
});

test("FSS-018 funnel conversion, leak finder and cohort retention equal hand arithmetic", async () => {
  const r = await call("FSS-018");
  const n = [1000, 640, 310, 150, 48];
  r.stages.forEach((s, i) => {
    near(s.conversionPct, (n[i + 1] / n[i]) * 100, 0.06);
    assert.equal(s.lost, n[i] - n[i + 1]);
  });
  near(r.overallConversionPct, 4.8, 0.001);
  assert.match(r.biggestAbsoluteLeak, /Leads/);
  assert.match(r.weakestConversion, /Proposal/);
  let active = 48;
  r.retention.forEach((m, i) => {
    const c = [2, 3, 1, 4, 2, 1][i],
      prev = active;
    active -= c;
    assert.equal(m.active, active);
    near(m.retentionPct, (active / 48) * 100, 0.06);
    near(m.monthlyChurnPct, (c / prev) * 100, 0.01);
  });
});

test("FSS-025 pipeline: weighted value, coverage, month forecast, stale and past-due flags", async () => {
  const r = await call("FSS-025");
  const p = { Lead: 0.1, Qualified: 0.25, Proposal: 0.5, Negotiation: 0.75 };
  const dv = [
    ["Proposal", 800000],
    ["Negotiation", 600000],
    ["Qualified", 1200000],
    ["Lead", 300000],
  ];
  const w = dv.map(([s, v]) => v * p[s]);
  assert.deepEqual(
    r.deals.map((d) => d.weighted),
    w,
  );
  assert.equal(r.rawPipeline, 2900000);
  assert.equal(
    r.weightedPipeline,
    w.reduce((s, v) => s + v, 0),
  );
  near(r.coverageRatio, 2900000 / 2000000, 0.001);
  near(r.weightedCoveragePct, (1180000 / 2000000) * 100, 0.06);
  assert.ok(r.deals.find((d) => d.id === "D3").flags.some((f) => /stale/.test(f)));
  assert.ok(r.deals.find((d) => d.id === "D4").flags.some((f) => /passed/.test(f)));
  assert.deepEqual(r.deals.find((d) => d.id === "D1").flags, []);
  assert.equal(r.forecastByMonth.find((m) => m.month === "2026-10").weighted, 480000);
});
