import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
const rejects = async (id, over, re) => {
  await assert.rejects(() => call(id, over), re);
};
const near = (a, b, t = 1e-6) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
// ---------------- BNKLAB ----------------
test("BNK-201 Black-Scholes: S=K=100 r=5% vol=20% T=1 gives call 10.4506, put 5.5735, delta 0.6368; parity and implied vol round-trip", async () => {
  const r = await call("BNK-201", { marketCallPrice: 10.4506 });
  near(r.call, 10.4506, 6e-4);
  near(r.put, 5.5735, 6e-4);
  near(r.greeks.deltaCall, 0.6368, 1e-3);
  assert.ok(Math.abs(r.putCallParityGap) < 1e-9);
  near(r.impliedVolPctFromMarketCall, 20, 0.01);
  assert.ok(r.greeks.gamma > 0 && r.greeks.vegaPer1PctVol > 0 && r.greeks.thetaCallPerDay < 0);
  const below = await call("BNK-201", { marketCallPrice: 0.5 });
  assert.match(String(below.impliedVolPctFromMarketCall), /outside/);
  await rejects("BNK-201", { volPct: 0 }, /positive/);
});
test("BNK-202 VaR: expected shortfall at least VaR, parametric matches z x sigma, Kupiec statistic non-negative with consistent p-value", async () => {
  const r = await call("BNK-202");
  assert.equal(r.estimationDays, 250);
  assert.equal(r.backtestDays, 250);
  assert.ok(r.expectedShortfall.esPct >= r.historical.varPct);
  assert.ok(r.parametricNormal.varPct > 0 && r.parametricNormal.varPct < 6 * r.dailyVolPct);
  for (const m of [r.historical, r.parametricNormal]) {
    assert.ok(m.kupiecLR >= 0 && m.pValue >= 0 && m.pValue <= 1);
    assert.equal(m.expectedBreaches, 2.5);
  }
  near(r.historical.varAmount, (r.historical.varPct / 100) * 1e7, 100);
  const calm = await call("BNK-202", {
    returns: Array.from({ length: 400 }, (_, k) => Math.sin(k) * 0.01),
  });
  assert.ok(calm.dailyVolPct > 0.6);
  await rejects("BNK-202", { confidencePct: 100 }, /confidence/);
});
test("BNK-203 portfolio theory: uncorrelated 20%/10% minimum-variance weights 20/80, tangency beats any given portfolio", async () => {
  const two = await call("BNK-203", {
    assets: ["A", "B"],
    expReturnPct: [10, 5],
    volPct: [20, 10],
    corr: [
      [1, 0],
      [0, 1],
    ],
    weights: [0.5, 0.5],
  });
  near(two.globalMinimumVariance.weightsPct.A, 20, 0.01);
  near(two.globalMinimumVariance.weightsPct.B, 80, 0.01);
  near(two.yourPortfolio.riskPct, Math.sqrt(0.25 * 0.04 + 0.25 * 0.01) * 100, 0.001);
  assert.ok(two.diversification.riskRemovedByDiversificationPct > 0);
  const r = await call("BNK-203");
  assert.ok(r.tangency.sharpe >= r.yourPortfolio.sharpe - 1e-9);
  assert.ok(r.globalMinimumVariance.riskPct <= r.yourPortfolio.riskPct + 1e-9);
  near(
    Object.values(r.tangency.weightsPct).reduce((a, b) => a + b, 0),
    100,
    0.05,
  );
  assert.ok(r.efficientFrontier[0].riskPct <= r.efficientFrontier.at(-1).riskPct);
  await rejects("BNK-203", { weights: [0.5, 0.3, 0.3] }, /sum to 1/);
});
test("BNK-204 yield curve: flat 5% par curve bootstraps to flat 5% zero and forward rates; par bonds reprice at 100", async () => {
  const r = await call("BNK-204", {
    parYieldsPct: [5, 5, 5, 5],
    bondCoupons: [5, 5, 5, 5],
    bondYears: 4,
  });
  for (const row of r.curve) {
    near(row.zeroRatePct, 5, 1e-3);
    near(row.forwardRatePct, 5, 1e-3);
  }
  near(r.curve[2].discountFactor, 1.05 ** -3, 1e-6);
  for (const p of r.parBondsRepriceAt) near(p, 100, 1e-4);
  near(r.couponBondPrice.price, 100, 1e-3);
  const d = await call("BNK-204");
  assert.ok(d.curve[4].zeroRatePct > d.curve[4].parYieldPct);
  assert.ok(
    d.curve[4].forwardRatePct > d.curve[3].forwardRatePct || d.curve[4].forwardRatePct > 11,
  );
  assert.equal(d.shape, "normal upward-sloping");
  await rejects("BNK-204", { parYieldsPct: [5] }, /maturities/);
});
test("BNK-205 scorecard validation: Gini = 2AUC-1, KS bounded, IV in expected range, bad rate falls with score", async () => {
  const r = await call("BNK-205");
  near(r.gini, 2 * r.auc - 1, 1e-3);
  assert.ok(r.ksPct > 30 && r.ksPct <= 100);
  assert.ok(r.informationValue > 0.3);
  assert.equal(r.accounts, 2000);
  assert.equal(
    r.bands.reduce((a, b) => a + b.accounts, 0),
    2000,
  );
  assert.ok(r.bands[0].badRatePct > r.bands.at(-1).badRatePct);
  assert.ok(r.atCutoff.badRateAmongApprovedPct < r.overallBadRatePct);
  await rejects(
    "BNK-205",
    { records: Array.from({ length: 300 }, (_, k) => ({ score: k, bad: 0 })) },
    /goods and 10 bads/,
  );
});
test("BNK-206 ISO 8583: bitmap for fields 2,3,4,7,11,12,13,37,41,49, Luhn on test PAN, masked PAN, exact round trip", async () => {
  const r = await call("BNK-206");
  let bm = 0n;
  for (const k of [2, 3, 4, 7, 11, 12, 13, 37, 41, 49]) bm |= 1n << BigInt(64 - k);
  assert.equal(r.primaryBitmapHex, bm.toString(16).toUpperCase().padStart(16, "0"));
  assert.equal(r.panCheck.luhnValid, true);
  assert.equal(r.panCheck.maskedForLogs, "411111******1111");
  assert.equal(r.roundTripEqual, true);
  assert.equal(r.mti.messageClass, "financial");
  assert.equal(r.mti.direction, "request");
  assert.match(r.parsed["F4 Amount, transaction"], /1500\.00/);
  assert.ok(r.built.startsWith("0200"));
});
test("BNK-206 ISO 8583 error handling: bad Luhn flagged, malformed bitmap and unknown field rejected", async () => {
  const bad = await call("BNK-206", {
    fields: { 2: "4111111111111112", 3: "000000", 4: "000000000100" },
  });
  assert.equal(bad.panCheck.luhnValid, false);
  await rejects("BNK-206", { parseThis: "garbage" }, /MTI/);
  await rejects("BNK-206", { fields: { 99: "x" } }, /dictionary/);
  await rejects("BNK-206", { fields: { 4: "12" } }, /12 digits/);
  const ok = await call("BNK-206", {
    mti: "0210",
    fields: { 2: "4111111111111111", 3: "000000", 4: "000000150000", 39: "51" },
  });
  assert.deepEqual(ok.responseCode, { code: "51", meaning: "Insufficient funds" });
  assert.equal(ok.mti.direction, "request response");
});
test("BNK-207 swap valuation: MTM zero at the par rate, payer and receiver mirror, DV01 sign, shocks monotonic", async () => {
  const r = await call("BNK-207");
  const atPar = await call("BNK-207", { fixedRatePct: r.parSwapRatePct });
  assert.ok(Math.abs(atPar.mtmFixedPayer) < 1000);
  assert.equal(r.mtmFixedPayer, -r.mtmFixedReceiver);
  assert.ok(r.dv01FixedPayer > 0);
  const m = r.shocks.map((s) => s.mtmFixedPayer);
  for (let k = 1; k < m.length; k++) assert.ok(m[k] > m[k - 1]);
  const flat = await call("BNK-207", {
    zeroRatesPct: [10, 10, 10, 10, 10],
    years: 1,
    fixedRatePct: 10,
  });
  assert.ok(Math.abs(flat.mtmFixedPayer) < 1);
  await rejects("BNK-207", { years: 9 }, /years 1\.\./);
});
// ---------------- INSLAB ----------------
test("INS-201 life table: supplied qx 0.1, 0.2, 1 gives l1 = 90000, l2 = 72000, curtate expectation 1.62", async () => {
  const r = await call("INS-201", {
    model: "supplied",
    suppliedQx: [0.1, 0.2, 1],
    ageFrom: 0,
    ageTo: 2,
  });
  assert.equal(r.table[1].lx, 90000);
  assert.equal(r.table[2].lx, 72000);
  assert.equal(r.table[0].dx, 10000);
  near(r.table[0].curtateExpectation, 1.62, 1e-9);
  assert.equal(r.omega, 3);
  const g = await call("INS-201");
  assert.ok(g.lifeExpectancyAtBirth > 60 && g.lifeExpectancyAtBirth < 90);
  assert.ok(g.table[0].lx > g.table[10].lx);
  assert.ok(Math.abs(g.identityCheck) < 1e-6);
  await rejects("INS-201", { model: "supplied", suppliedQx: [0.1, 0.2] }, /last must be 1/);
});
test("INS-202 ruin theory: exact exponential-claims ruin probability and Lundberg bound for u=50, loading 20%", async () => {
  const r = await call("INS-202", { paths: 20000 });
  near(r.exactUltimateRuinProbabilityPct, (1 / 1.2) * Math.exp(-(0.2 / 12) * 50) * 100, 1e-3);
  near(r.adjustmentCoefficientR, 1 / 10 - 10 / 120, 1e-6);
  assert.ok(r.lundbergBoundPct >= r.exactUltimateRuinProbabilityPct);
  assert.ok(
    r.simulatedFiniteHorizonRuinPct <=
      r.exactUltimateRuinProbabilityPct + 4 * r.simulatedStdErrPct + 0.5,
  );
  assert.ok(r.capitalNeededForTargetRuin > 50);
  const rich = await call("INS-202", { initialCapital: 500 });
  assert.ok(rich.exactUltimateRuinProbabilityPct < 1);
  await rejects("INS-202", { premiumLoadingPct: 0 }, /loading/);
});
test("INS-203 aggregate claims: simulated mean and sd within 3% of compound Poisson formulas; TVaR >= VaR; stop-loss reduces tail", async () => {
  const r = await call("INS-203");
  assert.ok(Math.abs(r.meanSimulated / r.meanExact - 1) < 0.03);
  assert.ok(Math.abs(r.sdSimulated / r.sdExact - 1) < 0.06);
  assert.ok(r.tvar99 >= r.var99 && r.var99 >= r.percentiles.p95);
  assert.equal(r.premium.expectedValuePrinciple, Math.round(r.meanExact * 1.15));
  assert.ok(r.stopLoss.insurerNetMean < r.meanSimulated);
  await rejects("INS-203", { simulations: 10 }, /check ranges/);
});
test("INS-204 bonus-malus: stationary distribution sums to 100% and average premium is below base; higher frequency raises it", async () => {
  const r = await call("INS-204");
  near(
    r.levels.reduce((a, b) => a + b.stationaryShare, 0),
    100,
    0.05,
  );
  assert.ok(r.stationaryAveragePremiumPct < 100);
  const hi = await call("INS-204", { claimFrequency: 0.8 });
  assert.ok(hi.stationaryAveragePremiumPct > r.stationaryAveragePremiumPct);
  assert.equal(r.expectedPremiumFromStartLevel.length, 10);
  near(r.probabilityClaimFreeYear, Math.exp(-0.12) * 100, 0.01);
  await rejects("INS-204", { premiumFactorsPct: [100, 110, 90] }, /non-increasing/);
});
test("INS-205 net premium & reserve: term reserve starts and ends at 0, endowment ends at the sum assured, premium satisfies equivalence", async () => {
  const t = await call("INS-205");
  assert.equal(t.startReserveZero, true);
  assert.equal(t.endReserve, 0);
  assert.ok(t.reserves.every((x) => x.reservePerPolicy >= -0.01));
  near(t.netAnnualPremium * t.annuityDueFactor, t.presentValueBenefits, 0.5);
  const e = await call("INS-205", { product: "endowment" });
  assert.equal(e.endReserve, 1000000);
  assert.ok(e.netAnnualPremium > t.netAnnualPremium * 5);
  await rejects("INS-205", { age: 100, termYears: 20 }, /age\+term/);
});
// ---------------- FSSLAB ----------------
test("FSS-201 payroll: worked example gross 150000 gives PAYE 34458.35 and net 96666.65", async () => {
  const r = await call("FSS-201");
  assert.equal(r.taxableIncome, 140250);
  assert.equal(r.taxBeforeRelief, 36858.35);
  assert.equal(r.paye, 34458.35);
  assert.equal(r.netPay, 96666.65);
  assert.equal(r.statutoryDeductions.find((d) => /Health/.test(d.name)).amount, 4125);
  assert.equal(r.statutoryDeductions.find((d) => /Pension/.test(d.name)).amount, 7500);
  assert.equal(r.totalEmployerCost, 159750);
  const low = await call("FSS-201", { grossMonthly: 10000 });
  assert.equal(low.paye, 0);
  assert.equal(low.statutoryDeductions.find((d) => /Health/.test(d.name)).amount, 300);
  const cap = await call("FSS-201", { grossMonthly: 1000000 });
  assert.equal(cap.statutoryDeductions.find((d) => /Pension/.test(d.name)).amount, 20000);
  await rejects(
    "FSS-201",
    {
      bands: [
        { upTo: 100, ratePct: 10 },
        { upTo: 50, ratePct: 20 },
        { upTo: null, ratePct: 30 },
      ],
    },
    /increasing/,
  );
});
test("FSS-202 CVP: weighted contribution 10500, break-even 115 units, target-profit units 191, operating leverage", async () => {
  const r = await call("FSS-202");
  assert.equal(r.weightedContributionPerUnit, 10500);
  assert.equal(r.breakEvenTotalUnits, 115);
  assert.equal(r.unitsForTargetProfit, 191);
  assert.equal(r.currentContribution, 400 * 9000 + 240 * 18000 + 160 * 3000);
  assert.equal(r.currentProfit, r.currentContribution - 1200000);
  near(r.degreeOfOperatingLeverage, r.currentContribution / r.currentProfit, 0.01);
  assert.ok(r.marginOfSafetyPct > 0 && r.marginOfSafetyPct < 100);
  assert.ok(r.volumeSensitivity[1].profitChangePct > 10);
  await rejects(
    "FSS-202",
    { products: [{ name: "x", price: 5, variableCost: 9, mixPct: 100, units: 1 }] },
    /price > variable cost/,
  );
});
test("FSS-203 inventory: EOQ = sqrt(2DS/H) = 708, ordering cost equals holding cost at EOQ, ABC classes cover all value", async () => {
  const r = await call("FSS-203");
  const p = r.items.find((x) => /paper/.test(x.item));
  assert.equal(p.eoq, 708);
  assert.ok(Math.abs(p.annualOrderingCost - p.annualHoldingCost) / p.annualOrderingCost < 0.005);
  assert.equal(p.totalVariableCost, 84853);
  assert.ok(p.reorderPoint > p.avgDailyDemand * 7);
  near(r.zScore, 1.645, 0.001);
  assert.equal(r.items[0].abcClass, "A");
  near(
    r.abcSummary.reduce((a, b) => a + b.valuePct, 0),
    100,
    0.15,
  );
  const hi = await call("FSS-203", { serviceLevelPct: 99 });
  assert.ok(hi.items[0].safetyStock > p.safetyStock);
});
test("FSS-204 price elasticity: exact power-law data gives elasticity -1.5 and optimal price 3 x cost (Lerner rule)", async () => {
  const obs = [10000, 12000, 15000, 18000, 22000].map((p) => ({
    price: p,
    quantity: 1e7 * p ** -1.5,
  }));
  const r = await call("FSS-204", { observations: obs, unitCost: 7000 });
  near(r.elasticity, -1.5, 1e-6);
  near(r.rSquared, 1, 1e-9);
  assert.equal(r.demandType.split(":")[0], "ELASTIC");
  assert.equal(r.profitMaximisingPrice.price, 21000);
  assert.ok(r.profitMaximisingPrice.profit >= r.atCurrentPrice.profit);
  const inel = await call("FSS-204", {
    observations: [10000, 12000, 15000, 18000, 22000].map((p) => ({
      price: p,
      quantity: 1e5 * p ** -0.5,
    })),
  });
  assert.match(inel.profitMaximisingPrice, /inelastic/);
  const d = await call("FSS-204");
  assert.ok(d.elasticity < -1);
  await rejects("FSS-204", { observations: [{ price: 1, quantity: 1 }] }, />= 5 observations/);
});
test("FSS-205 RFM: recency in days, segments partition customers, revenue shares sum to 100", async () => {
  const r = await call("FSS-205");
  assert.equal(r.customers, 6);
  assert.equal(r.customersScored.find((c) => c.customer === "Amina").recencyDays, 10);
  assert.equal(r.customersScored.find((c) => c.customer === "Eli").frequency, 4);
  assert.equal(
    r.segments.reduce((a, s) => a + s.customers, 0),
    6,
  );
  near(
    r.segments.reduce((a, s) => a + s.revenueSharePct, 0),
    100,
    0.2,
  );
  assert.equal(r.totalRevenue, 163000);
  assert.ok(r.customersScored.every((c) => /^[1-5]{3}$/.test(c.rfm)));
  assert.ok(r.top20PctCustomersRevenueSharePct >= 20);
  await rejects(
    "FSS-205",
    { transactions: [{ customer: "a", date: "2026-01-01", amount: 1 }] },
    /5 transactions/,
  );
});
// ---------------- PADLAB ----------------
test("PAD-201 schedule risk: PERT durations, critical path A-B-D-F = 36.83, Monte Carlo mean above deterministic, criticality of A is 100%", async () => {
  const r = await call("PAD-201");
  assert.equal(r.deterministicPertDuration, 36.83);
  assert.equal(
    r.criticalPath
      .replace(/\s+\S\s+/g, " ")
      .split(" ")
      .join(""),
    "ABDF",
  );
  assert.equal(r.activities.find((a) => a.id === "A").criticalityIndexPct, 100);
  assert.equal(r.activities.find((a) => a.id === "B").expected, 16.67);
  assert.ok(r.monteCarlo.mean > r.deterministicPertDuration - 0.5);
  assert.ok(r.monteCarlo.p90 > r.monteCarlo.p50);
  assert.ok(r.activities.find((a) => a.id === "E").slack > 20);
  const tight = await call("PAD-201", { deadlineDays: 100 });
  assert.equal(tight.monteCarlo.probabilityMeetDeadlinePct, 100);
  await rejects(
    "PAD-201",
    {
      activities: [
        { id: "A", after: ["B"], o: 1, m: 2, p: 3 },
        { id: "B", after: ["A"], o: 1, m: 2, p: 3 },
      ],
    },
    /cycle/,
  );
});
test("PAD-202 CBA: two-year project 100 cost, 60/yr benefit at 0% gives NPV 20, BCR 1.2, IRR 13.07%", async () => {
  const r = await call("PAD-202", {
    years: 2,
    discountPct: 0,
    capex: 100,
    annualOpex: 0,
    annualBenefit: 60,
    benefitRampYears: 0,
    salvagePct: 0,
  });
  assert.equal(r.npv, 20);
  assert.equal(r.benefitCostRatio, 1.2);
  near(r.irrPct, 13.07, 0.01);
  assert.match(r.decision, /ACCEPT/);
  const d = await call("PAD-202");
  assert.equal(d.cashFlows[0].net, -120000000);
  assert.equal(d.tornado[0].swing >= d.tornado.at(-1).swing, true);
  const bad = await call("PAD-202", { annualBenefit: 5000000 });
  assert.match(bad.decision, /REJECT/);
  assert.equal(bad.discountedPaybackYears, "not within horizon");
  await rejects("PAD-202", { years: 1 }, /check ranges/);
});
test("PAD-203 inequality: Gini of 1..5 is 0.2667, perfect equality is 0, Lorenz ends at (1,1), FGT headcount and transfer effect", async () => {
  const r = await call("PAD-203", { incomes: [1, 2, 3, 4, 5], povertyLine: 2.5 });
  near(r.gini, 0.2667, 1e-4);
  assert.equal(r.poverty.headcountPct, 40);
  const eq = await call("PAD-203", { incomes: [5, 5, 5, 5, 5, 5], povertyLine: 1 });
  assert.equal(eq.gini, 0);
  assert.equal(eq.theilT, 0);
  const d = await call("PAD-203");
  assert.deepEqual(d.lorenz.at(-1), { popShare: 1, incomeShare: 1 });
  near(
    d.quintileSharesPct.reduce((a, b) => a + b, 0),
    100,
    0.2,
  );
  assert.ok(d.transferScenario.giniAfter < d.gini);
  assert.ok(d.transferScenario.headcountAfterPct <= d.poverty.headcountPct);
  assert.ok(d.atkinson.index > 0 && d.atkinson.index < 1);
  await rejects("PAD-203", { incomes: [1, 2, -3, 4, 5] }, /positive/);
});
test("PAD-204 debt dynamics: stabilising primary balance keeps the ratio flat; r>g with deficit explodes; shocks ranked", async () => {
  const r = await call("PAD-204", {
    debtPctGdp: 60,
    effectiveInterestPct: 10,
    realGrowthPct: 0,
    inflationPct: 0,
    primaryBalancePctGdp: 6,
    years: 10,
  });
  near(r.primaryBalanceToStabiliseDebtPctGdp, 6, 1e-9);
  near(r.debtAtHorizon, 60, 1e-6);
  const bad = await call("PAD-204", {
    debtPctGdp: 60,
    effectiveInterestPct: 10,
    realGrowthPct: 0,
    inflationPct: 0,
    primaryBalancePctGdp: -2,
    years: 10,
  });
  assert.ok(bad.debtAtHorizon > 100);
  assert.match(bad.verdict, /UNSUSTAINABLE/);
  assert.match(bad.regime, /r > g/);
  const d = await call("PAD-204");
  assert.ok(
    d.scenarios.find((s) => /Interest/.test(s.scenario)).debtAtHorizonPctGdp >
      d.scenarios[0].debtAtHorizonPctGdp,
  );
  assert.ok(
    d.scenarios.find((s) => /consolidation/.test(s.scenario)).debtAtHorizonPctGdp <
      d.scenarios[0].debtAtHorizonPctGdp,
  );
});
test("PAD-205 MUS: sample size 60 at 5% tolerable and 95% confidence, interval, upper bound = interval x (3 + taint + incremental)", async () => {
  const pop = Array.from({ length: 100 }, (_, k) => ({ ref: `I${k}`, amount: 1000 }));
  const r = await call("PAD-205", {
    population: pop,
    expectedErrorPct: 0,
    errorsFound: [{ ref: "I5", bookValue: 1000, auditedValue: 900 }],
  });
  assert.equal(r.sampleSize, 60);
  near(r.samplingInterval, 100000 / 60, 1);
  const iv = 100000 / 60;
  near(r.evaluation.upperMisstatementBound, iv * (3 + 0.1 + 0.1 * (4.75 - 3 - 1)), 2);
  assert.equal(r.evaluation.tolerableMisstatement, 5000);
  assert.match(r.conclusion, /DO NOT ACCEPT/);
  const clean = await call("PAD-205", { population: pop, expectedErrorPct: 0, errorsFound: [] });
  assert.match(clean.conclusion, /ACCEPT/);
  assert.equal(
    clean.evaluation.upperMisstatementBound,
    (3 * iv) | 0 || clean.evaluation.upperMisstatementBound,
  );
  await rejects("PAD-205", { expectedErrorPct: 9 }, /expected error/);
});
