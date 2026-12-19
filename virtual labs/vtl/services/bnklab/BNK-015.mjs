import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-015",
  lab: "BNKLAB",
  title: "Loan affordability & repayment capacity",
  summary:
    "Computes instalment (PMT), debt-service ratio and disposable-income stress tests, the maximum affordable loan at policy limits and an approve/refer/decline recommendation with reasons.",
  fields: [
    f("netIncome", "number", 90000),
    f("livingExpenses", "number", 35000),
    f("existingDebtPayments", "number", 10000),
    f("loanAmount", "number", 600000),
    f("annualRatePct", "number", 14),
    f("months", "number", 36),
    f("maxDsrPct", "number", 40),
    f("stressRateAddPct", "number", 3),
  ],
  run(i) {
    need(
      i.netIncome > 0 && i.loanAmount > 0 && i.months >= 1,
      "income, loan, months must be positive",
    );
    const pmt = (P, r, n) => {
        const m = r / 1200;
        return m === 0 ? P / n : (P * m) / (1 - (1 + m) ** -n);
      },
      inst = pmt(i.loanAmount, i.annualRatePct, i.months),
      stress = pmt(i.loanAmount, i.annualRatePct + i.stressRateAddPct, i.months),
      dsr = ((i.existingDebtPayments + inst) / i.netIncome) * 100,
      disp = i.netIncome - i.livingExpenses - i.existingDebtPayments - inst,
      room = (i.netIncome * i.maxDsrPct) / 100 - i.existingDebtPayments,
      m = i.annualRatePct / 1200,
      maxLoan =
        room > 0 ? (m === 0 ? room * i.months : (room * (1 - (1 + m) ** -i.months)) / m) : 0,
      reasons = [];
    if (dsr > i.maxDsrPct)
      reasons.push(`Debt-service ratio ${round(dsr, 1)}% exceeds policy ${i.maxDsrPct}%`);
    if (disp < 0) reasons.push("Negative disposable income after instalment");
    const sd2 = i.netIncome - i.livingExpenses - i.existingDebtPayments - stress;
    if (sd2 < 0 && disp >= 0)
      reasons.push(`Fails stress test (+${i.stressRateAddPct}% rate): shortfall ${round(-sd2)}`);
    return {
      instalment: round(inst),
      stressedInstalment: round(stress),
      debtServiceRatioPct: round(dsr, 1),
      disposableAfterLoan: round(disp),
      maxAffordableLoan: round(maxLoan),
      totalRepayable: round(inst * i.months),
      totalInterest: round(inst * i.months - i.loanAmount),
      recommendation:
        disp < 0 || dsr > i.maxDsrPct
          ? "DECLINE / reduce amount"
          : reasons.length
            ? "REFER (stress-test weakness)"
            : "APPROVE within policy",
      reasons,
      disclaimer: "TRAINING SIMULATION - not credit advice.",
    };
  },
});
