import test from "node:test";
import assert from "node:assert/strict";
import { call } from "./helpers.mjs";
const npv = (r, f) => f.reduce((s, c, t) => s + c / (1 + r) ** t, 0);
test("BNK-101 capital budgeting: NPV recomputed, IRR makes NPV zero, ranking by PI", async () => {
  const r = await call("BNK-101");
  const p = r.projects[0];
  assert.ok(
    Math.abs(p.npv - Math.round(npv(0.12, [-2000000, 600000, 700000, 800000, 800000, 700000]))) <=
      1,
  );
  assert.ok(
    Math.abs(npv(p.irrPct / 100, [-2000000, 600000, 700000, 800000, 800000, 700000])) < 500,
  );
  assert.equal(r.projects[2].decision, "ACCEPT (NPV > 0)");
  assert.ok(r.capitalRationing.chosenByProfitabilityIndex[0] === "New server room");
  const neg = await call("BNK-101", { discountRatePct: 40 });
  assert.ok(neg.projects.every((x) => x.npv < 0));
});
test("BNK-102 bond: textbook price 89.406, duration < maturity, convexity improves the estimate", async () => {
  const r = await call("BNK-102");
  assert.equal(r.priceAtYield, 89.406);
  assert.ok(r.macaulayDurationYears < 10 && r.macaulayDurationYears > 4);
  assert.ok(Math.abs(r.modifiedDuration - r.macaulayDurationYears / 1.07) < 0.001);
  assert.ok(
    Math.abs(r.shock.durationPlusConvexityEstimate - r.shock.exactPriceChange) <
      Math.abs(r.shock.durationOnlyEstimate - r.shock.exactPriceChange),
  );
  const par = await call("BNK-102", { yieldPct: 12 });
  assert.ok(Math.abs(par.priceAtYield - 100) < 1e-6);
  const y = await call("BNK-102", { marketPrice: 89.406 });
  assert.ok(Math.abs(y.yieldToMaturityFromPricePct - 14) < 0.01);
});
test("BNK-103 T-bill: price, yield and effective return are linked correctly", async () => {
  const r = await call("BNK-103");
  assert.equal(r.purchasePrice, 97625);
  assert.equal(r.interestEarnedAtMaturity, 2375);
  assert.ok(Math.abs(r.yieldPct - (2375 / 97625) * (364 / 91) * 100) < 0.001);
  assert.ok(r.yieldPct > r.discountRatePct && r.effectiveAnnualReturnPct > r.yieldPct);
});
test("BNK-104 mobile money: fees, limit rejection, unknown wallet and trust-account break equal to fees", async () => {
  const r = await call("BNK-104");
  assert.deepEqual(
    r.results.map((x) => x.status),
    ["POSTED", "POSTED", "REJECTED", "POSTED", "POSTED", "REJECTED"],
  );
  assert.equal(r.feeRevenue, 110);
  assert.equal(r.closingWallets.W1, 13447);
  assert.equal(r.totalEMoneyInWallets, 71390);
  assert.equal(r.reconciliationDifference, 110);
  assert.equal(r.reconciled, false);
});
test("BNK-105 SACCO: entitlement = deposits x multiplier, guarantor cover capped by free deposits, payouts within distributable", async () => {
  const r = await call("BNK-105");
  assert.equal(r.loanDecision.entitlement, 360000);
  assert.equal(r.loanDecision.shortfallNeedingGuarantors, 140000);
  assert.equal(r.loanDecision.guarantors[1].effectiveCover, 26667);
  assert.equal(r.loanDecision.guarantorCover, 176667);
  const s = r.surplusDistribution;
  assert.equal(s.statutoryReserve, 240000);
  const paid = s.memberPayouts.reduce((a, m) => a + m.dividend + m.rebate, 0);
  assert.ok(paid <= s.distributable + 5);
});
test("BNK-106 double entry: balanced trial balance and accounting equation; unbalanced journal rejected", async () => {
  const r = await call("BNK-106");
  assert.equal(r.trialBalance.totalDebit, r.trialBalance.totalCredit);
  assert.equal(r.incomeStatement.netProfit, 150000);
  assert.equal(r.balanceSheet.totalAssets, 850000);
  assert.equal(r.balanceSheet.equity.total, 650000);
  assert.equal(r.balanceSheet.accountingEquationHolds, true);
  await assert.rejects(
    call("BNK-106", {
      journal: [
        {
          ref: "X",
          lines: [
            { account: "Cash", dr: 100 },
            { account: "Capital", cr: 90 },
          ],
        },
      ],
    }),
    /unbalanced/,
  );
});
test("BNK-107 depreciation: every method depreciates cost - residual; SYD year 1 = 5/15 of base", async () => {
  const r = await call("BNK-107");
  for (const [m, s] of Object.entries(r.schedules)) {
    assert.equal(Math.round(s.at(-1).accumulated), 1080000, m);
    assert.ok(Math.abs(s.at(-1).carryingAmount - 120000) < 1);
  }
  assert.equal(r.schedules["sum-of-years-digits"][0].depreciation, 360000);
  assert.equal(r.schedules["straight-line"][0].depreciation, 216000);
  assert.equal(r.disposal["straight-line"].gainOrLoss, 500000 - 552000);
});
test("BNK-108 clearing calendar: cut-off, weekend/holiday skipping, dishonour window", async () => {
  const r = await call("BNK-108");
  const m = Object.fromEntries(r.schedule.map((x) => [x.item, x]));
  assert.equal(m["CHQ-1"].valueDate, "2026-12-14");
  assert.equal(m["CHQ-2"].processedOn, "2026-12-11");
  assert.equal(m["CHQ-2"].valueDate, "2026-12-16");
  assert.equal(m["CHQ-3"].valueDate, "2026-12-29");
  assert.equal(m["CHQ-3"].dishonoured.returnedByDate, "2026-12-31");
  assert.equal(m["EFT-1"].valueDate, "2026-12-14");
});
test("BNK-109 capital adequacy: RWA and ratios by hand", async () => {
  const r = await call("BNK-109");
  assert.equal(r.riskWeightedAssets.credit, 5590);
  assert.equal(r.riskWeightedAssets.total, 6360);
  assert.equal(r.ratios[0].valuePct, 14.15);
  assert.equal(r.totalAssets, 10000);
  assert.deepEqual(r.breaches, ["Loan-to-deposit"]);
  const bad = await call("BNK-109", { coreCapital: 300 });
  assert.ok(bad.breaches.includes("Core capital / RWA"));
  assert.ok(bad.capitalNeededToMeetTotalCar > 0);
});
test("BNK-110 ECL: staging triggers and Stage 3 = EAD x LGD; stress raises provisions", async () => {
  const r = await call("BNK-110");
  assert.deepEqual(
    r.loans.map((l) => l.stage),
    [1, 2, 3, 1],
  );
  assert.equal(r.loans[2].ecl, 300000);
  assert.equal(r.byStage[2].coveragePct, 60);
  assert.ok(r.stress.totalEcl > r.totalEcl);
  assert.ok(r.byStage[1].coveragePct > r.byStage[0].coveragePct);
});
test("INS-101 reinsurance: quota share 30%, surplus line fraction, XoL layer", async () => {
  const r = await call("INS-101");
  const r2 = r.perRisk[1];
  assert.equal(r2.quotaShareRecovery, 540000);
  assert.equal(r2.surplusCededPct, 66.7);
  assert.equal(r2.surplusRecovery, 1200000);
  assert.equal(r2.xolRecovery, 1300000);
  assert.equal(r.perRisk[3].uncoveredAboveTreatyCapacity, 4000000);
  assert.equal(r.perRisk[0].xolRecovery, 0);
});
test("INS-102 Buhlmann credibility: Z = n/(n+k), premiums lie between own mean and collective", async () => {
  const g = { A: [10, 12, 11, 13], B: [30, 28, 33, 29], C: [20, 21, 19, 22] };
  const r = await call("INS-102", { groups: g });
  const n = 4,
    m = Object.values(g).map((a) => a.reduce((x, y) => x + y) / n),
    X = m.reduce((a, b) => a + b) / 3,
    s2 =
      Object.values(g).reduce(
        (s, a, j) => s + a.reduce((t, x) => t + (x - m[j]) ** 2, 0) / (n - 1),
        0,
      ) / 3,
    vhm = m.reduce((s, x) => s + (x - X) ** 2, 0) / 2 - s2 / n,
    Z = n / (n + s2 / vhm);
  assert.ok(Math.abs(r.credibilityFactorZ - Z) < 1e-3);
  for (const [k, row] of r.groups.entries())
    assert.ok(
      row.credibilityPremium >= Math.min(m[k], X) - 0.01 &&
        row.credibilityPremium <= Math.max(m[k], X) + 0.01,
    );
});
test("INS-103 chain ladder: age-to-age factors and IBNR by hand", async () => {
  const r = await call("INS-103");
  assert.deepEqual(r.ageToAgeFactors, [1.8209, 1.2237, 1.0682]);
  assert.equal(r.byAccidentYear[0].ibnrChainLadder, 0);
  const ay4 = r.byAccidentYear[3];
  assert.ok(Math.abs(ay4.ultimateChainLadder - 1400 * 1.8209 * 1.2237 * 1.0682) < 1);
  assert.ok(
    Math.abs(ay4.ultimateBF - (1400 + 4200 * 0.75 * (1 - 1 / ay4.cumulativeDevFactor))) < 1,
  );
});
test("INS-104 rate adequacy: loss, expense, combined ratios and indicated change", async () => {
  const r = await call("INS-104");
  assert.equal(r.lossRatioPct, 78);
  assert.equal(r.expenseRatioPct, 25);
  assert.equal(r.combinedRatioPct, 103);
  assert.equal(r.underwritingResult, -1500000);
  assert.equal(r.overallResult, 1700000);
  assert.ok(Math.abs(r.indicatedRateChangePct - ((0.78 * 1.04) / 0.7 - 1) * 100) < 0.01);
});
test("INS-105 life pricing: premiums reproduce from the mortality law; annuity > 0; loading applied", async () => {
  const r = await call("INS-105");
  const px = (x) => Math.exp(-(0.0007 + (0.00004 * 1.1 ** x * 0.1) / Math.log(1.1)));
  let s = 1;
  for (let k = 0; k < 10; k++) s *= px(35 + k);
  assert.ok(Math.abs(r.survivalProbabilities["from 35, survive 10y"] - s) < 1e-4);
  assert.ok(Math.abs(r.term.loadedAnnualPremium / r.term.netAnnualPremium - 1.2) < 0.001);
  assert.ok(r.endowment.netAnnualPremium > r.term.netAnnualPremium);
  assert.ok(r.wholeLife.netAnnualPremium > r.term.netAnnualPremium);
  assert.ok(r.lifeAnnuity.annuityDueFactor > 5 && r.lifeAnnuity.annuityDueFactor < 15);
});
test("FSS-101 commission: marginal tiers, accelerator, gate and clawback", async () => {
  const r = await call("FSS-101");
  const m = Object.fromEntries(r.reps.map((x) => [x.rep, x]));
  assert.equal(m.Amina.netRevenue, 1160000);
  assert.equal(m.Amina.baseCommission, 32200);
  assert.equal(m.Amina.acceleratorBonus, 6600);
  assert.equal(m.Amina.commission, 38800);
  assert.equal(m.Dee.commission, 0);
  assert.equal(m.Chao.returnsClawedBack, 0);
});
test("FSS-102 cohorts: sizes add up, retention in range, lifetime = 1/churn", async () => {
  const r = await call("FSS-102");
  assert.equal(
    r.cohorts.reduce((s, c) => s + c.customers, 0),
    7,
  );
  for (const c of r.cohorts) {
    assert.equal(c.retentionPctByAge[0], 100);
    assert.ok(c.retentionPctByAge.every((x) => x >= 0 && x <= 100));
  }
  assert.ok(Math.abs(r.expectedCustomerLifetimeMonths - 1 / (1 - r.monthlyRetentionUsed)) < 0.06);
  assert.ok(r.customerLifetimeValue > 0);
});
test("FSS-103 A/B test: z statistic, p-value, interval and sample size", async () => {
  const r = await call("FSS-103");
  assert.ok(Math.abs(r.z - 2.144) < 0.01);
  assert.ok(Math.abs(r.pValue - 0.032) < 0.002);
  assert.equal(r.significant, true);
  assert.ok(r.confidenceIntervalDifference_pp[0] > 0 && r.confidenceIntervalDifference_pp[1] > 1.5);
  assert.ok(Math.abs(r.sampleSizePerArmToDetect.perArm - 31234) < 400);
  const tie = await call("FSS-103", { variantConversions: 240, variantVisitors: 4800 });
  assert.equal(tie.significant, false);
  assert.equal(tie.z, 0);
});
