import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "BNK-103",
  lab: "BNKLAB",
  title: "Treasury bill pricing: discount rate vs yield vs effective annual return",
  summary:
    "Converts between the quoted discount rate, issue price, money-market yield, bond-equivalent yield and effective annual return of a discount instrument using a stated day-count, shows why the discount rate understates the true return, and computes the return on a bill sold before maturity.",
  fields: [
    f("faceValue", "number", 100000),
    f("days", "number", 91),
    f("discountRatePct", "number", 9.5),
    f("dayCountBasis", "number", 364, "360 / 364 / 365"),
    f("sellAfterDays", "number", 40),
    f("sellDiscountRatePct", "number", 9.0),
  ],
  run(i) {
    need(
      i.faceValue > 0 &&
        i.days > 0 &&
        [360, 364, 365].includes(i.dayCountBasis) &&
        i.sellAfterDays > 0 &&
        i.sellAfterDays < i.days,
      "face>0, 0<sellAfterDays<days, basis 360/364/365",
    );
    const d = i.discountRatePct / 100,
      B = i.dayCountBasis,
      P = i.faceValue * (1 - (d * i.days) / B),
      y = ((i.faceValue - P) / P) * (B / i.days),
      eff = (1 + (i.faceValue - P) / P) ** (365 / i.days) - 1,
      rem = i.days - i.sellAfterDays,
      ds = i.sellDiscountRatePct / 100,
      sell = i.faceValue * (1 - (ds * rem) / B),
      hold = (sell - P) / P,
      held = hold * (365 / i.sellAfterDays);
    return {
      purchasePrice: round(P, 2),
      interestEarnedAtMaturity: round(i.faceValue - P, 2),
      discountRatePct: i.discountRatePct,
      yieldPct: round(y * 100, 3),
      effectiveAnnualReturnPct: round(eff * 100, 3),
      discountUnderstatesBy_pp: round((y - d) * 100, 3),
      earlySale: {
        daysHeld: i.sellAfterDays,
        daysRemaining: rem,
        sellPrice: round(sell, 2),
        holdingPeriodReturnPct: round(hold * 100, 3),
        annualisedPct: round(held * 100, 2),
        outcome:
          sell > P ? "gain from falling rates / time" : "LOSS: rates rose more than time accrual",
      },
      withholdingNote:
        "Tax treatment and withholding differ by jurisdiction: apply the current rule to the interest line.",
      why: "The discount rate is computed on face value, the investor pays less than face, so the true yield on the money invested is always higher.",
    };
  },
});
