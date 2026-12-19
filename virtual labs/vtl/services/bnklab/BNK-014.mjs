import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-014",
  lab: "BNKLAB",
  title: "Credit scorecard assessment (synthetic profiles)",
  summary:
    "Applies a transparent points-based scorecard to synthetic applicant data, shows each factor's points, maps score to risk band and decision, and states policy overrides.",
  fields: [
    f("applicant", "json", {
      monthsEmployed: 30,
      monthlyIncome: 85000,
      existingDebtPayments: 12000,
      missedPayments12m: 1,
      accountAgeMonths: 40,
      savingsBalance: 60000,
    }),
  ],
  run(i) {
    const a = i.applicant,
      dti = a.existingDebtPayments / a.monthlyIncome;
    need(a.monthlyIncome > 0, "income must be > 0");
    const P = [
        {
          f: "Employment stability",
          pts: a.monthsEmployed >= 36 ? 80 : a.monthsEmployed >= 12 ? 55 : 20,
        },
        {
          f: "Income level",
          pts: a.monthlyIncome >= 100000 ? 80 : a.monthlyIncome >= 50000 ? 60 : 30,
        },
        { f: "Debt-to-income", pts: dti <= 0.2 ? 90 : dti <= 0.35 ? 60 : dti <= 0.5 ? 25 : 0 },
        {
          f: "Payment history",
          pts:
            a.missedPayments12m === 0
              ? 100
              : a.missedPayments12m === 1
                ? 55
                : a.missedPayments12m === 2
                  ? 25
                  : 0,
        },
        {
          f: "Relationship length",
          pts: a.accountAgeMonths >= 36 ? 60 : a.accountAgeMonths >= 12 ? 40 : 15,
        },
        {
          f: "Savings buffer",
          pts:
            a.savingsBalance >= a.monthlyIncome * 3
              ? 70
              : a.savingsBalance >= a.monthlyIncome
                ? 45
                : 15,
        },
      ],
      score = sum(P.map((p) => p.pts)),
      max = 480,
      pct = score / max,
      band =
        pct >= 0.75
          ? "A (low risk)"
          : pct >= 0.55
            ? "B (moderate)"
            : pct >= 0.4
              ? "C (elevated)"
              : "D (high)",
      overrides = [
        a.missedPayments12m >= 3 && "Automatic decline: 3+ missed payments",
        dti > 0.5 && "Automatic decline: DTI above 50%",
      ].filter(Boolean);
    return {
      factors: P,
      score,
      maxScore: max,
      band,
      debtToIncomePct: round(dti * 100, 1),
      decision: overrides.length
        ? "DECLINE (policy override)"
        : pct >= 0.55
          ? "APPROVE for further affordability check"
          : pct >= 0.4
            ? "REFER to credit committee"
            : "DECLINE",
      overrides,
      fairnessNote:
        "Scorecard uses only financial behaviour variables; protected attributes are excluded.",
      disclaimer: "TRAINING SIMULATION on synthetic applicants.",
    };
  },
});
