import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-016",
  lab: "BNKLAB",
  title: "Amortisation schedule generator & verifier",
  summary:
    "Generates reducing-balance or flat-rate schedules with interest/principal split, totals and effective APR; verifies a student-supplied instalment or closing balance and shows the discrepancy.",
  fields: [
    f("principal", "number", 300000),
    f("annualRatePct", "number", 12),
    f("months", "number", 12),
    f("method", "text", "reducing", "reducing | flat"),
    f("studentInstalment", "number", 26000),
  ],
  run(i) {
    need(
      i.principal > 0 && i.months >= 1 && i.annualRatePct >= 0,
      "principal>0, months>=1, rate>=0",
    );
    const r = i.annualRatePct / 1200;
    let inst,
      sched = [],
      bal = i.principal;
    if (i.method === "flat") {
      inst = (i.principal * (1 + (i.annualRatePct / 100) * (i.months / 12))) / i.months;
      const intM = (i.principal * (i.annualRatePct / 100)) / 12,
        prM = i.principal / i.months;
      for (let k = 1; k <= i.months; k++) {
        bal -= prM;
        sched.push({
          n: k,
          instalment: round(inst),
          interest: round(intM),
          principal: round(prM),
          balance: round(Math.max(0, bal)),
        });
      }
    } else {
      need(i.method === "reducing", "method must be reducing or flat");
      inst = r === 0 ? i.principal / i.months : (i.principal * r) / (1 - (1 + r) ** -i.months);
      for (let k = 1; k <= i.months; k++) {
        const it = bal * r,
          pr = inst - it;
        bal -= pr;
        sched.push({
          n: k,
          instalment: round(inst),
          interest: round(it),
          principal: round(pr),
          balance: round(Math.abs(bal) < 0.005 ? 0 : bal),
        });
      }
    }
    let lo = 0,
      hi = 5;
    for (let k = 0; k < 100; k++) {
      const mid = (lo + hi) / 2,
        pv = sum(sched.map((s) => s.instalment / (1 + mid) ** s.n));
      pv > i.principal ? (lo = mid) : (hi = mid);
    }
    const apr = ((1 + lo) ** 12 - 1) * 100;
    return {
      instalment: round(inst),
      totalPaid: round(inst * i.months),
      totalInterest: round(inst * i.months - i.principal),
      effectiveAnnualRatePct: round(apr, 2),
      schedule: sched,
      verification: {
        studentInstalment: i.studentInstalment,
        correct: round(inst),
        difference: round(i.studentInstalment - inst),
        ok: Math.abs(i.studentInstalment - inst) < 1,
        hint:
          Math.abs(i.studentInstalment - inst) < 1
            ? "Correct."
            : "Check whether you used the monthly rate (annual ÷ 12) and the annuity formula P·r / (1 − (1+r)^−n).",
      },
      disclaimer: "TRAINING SIMULATION.",
    };
  },
});
