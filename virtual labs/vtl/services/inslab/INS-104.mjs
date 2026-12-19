import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "INS-104",
  lab: "INSLAB",
  title: "Rate adequacy: loss ratio, combined ratio & indicated rate change",
  summary:
    "Compares earned premium with incurred claims, expenses and commission to compute loss, expense and combined ratios, solves the indicated rate change for a target profit margin, and tests whether the portfolio is underwriting at a profit.",
  fields: [
    f("earnedPremium", "number", 50000000),
    f("incurredClaims", "number", 36500000),
    f("ibnr", "number", 2500000),
    f("expenses", "number", 7500000),
    f("commissionPct", "number", 10),
    f("investmentIncome", "number", 3200000),
    f("targetProfitPct", "number", 5),
    f("trendPct", "number", 4, "claims inflation next year"),
  ],
  run(i) {
    need(i.earnedPremium > 0, "earnedPremium>0");
    const claims = i.incurredClaims + i.ibnr,
      comm = (i.earnedPremium * i.commissionPct) / 100,
      LR = claims / i.earnedPremium,
      ER = (i.expenses + comm) / i.earnedPremium,
      CR = LR + ER,
      UW = i.earnedPremium - claims - i.expenses - comm,
      trendedLR = LR * (1 + i.trendPct / 100),
      permissible = 1 - i.targetProfitPct / 100 - ER,
      indicated = trendedLR / permissible - 1;
    return {
      lossRatioPct: round(LR * 100, 2),
      expenseRatioPct: round(ER * 100, 2),
      combinedRatioPct: round(CR * 100, 2),
      underwritingResult: round(UW, 0),
      investmentIncome: i.investmentIncome,
      overallResult: round(UW + i.investmentIncome, 0),
      operatingRatioPct: round(
        ((claims + i.expenses + comm - i.investmentIncome) / i.earnedPremium) * 100,
        2,
      ),
      underwritingStatus:
        CR < 1 ? "Underwriting profit" : "Underwriting LOSS: relies on investment income",
      permissibleLossRatioPct: round(permissible * 100, 2),
      indicatedRateChangePct: round(indicated * 100, 2),
      recommendation:
        indicated > 0.005
          ? `Raise rates about ${round(indicated * 100, 1)}% to reach a ${i.targetProfitPct}% margin after ${i.trendPct}% claims trend`
          : "Rates adequate for the target margin",
      note: "Simplified loss-ratio method: ignores premium on-levelling, exposure changes and large-loss capping.",
    };
  },
});
