import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "INS-009",
  lab: "INSLAB",
  title: "Claim calculation: average clause, excess & limits",
  summary:
    "Applies underinsurance (average) clause, excess/deductible, per-item and overall limits in the correct order to produce the payable amount with every step shown.",
  fields: [
    f("valueAtRisk", "number", 2000000),
    f("sumInsured", "number", 1500000),
    f("loss", "number", 600000),
    f("excessFixed", "number", 20000),
    f("excessPct", "number", 0, "% of claim (0 = unused)"),
    f("limit", "number", 1000000),
    f("applyAverage", "number", 1),
  ],
  run(i) {
    need(i.valueAtRisk > 0 && i.sumInsured > 0 && i.loss >= 0, "value, sum insured > 0; loss >= 0");
    const steps = [];
    let c = Math.min(i.loss, i.valueAtRisk);
    steps.push({ step: "Loss (capped at value at risk)", amount: c });
    const ratio = Math.min(1, i.sumInsured / i.valueAtRisk);
    if (i.applyAverage && ratio < 1) {
      c = c * ratio;
      steps.push({
        step: `Average clause: ${i.sumInsured}/${i.valueAtRisk} = ${round(ratio, 4)}`,
        amount: round(c),
      });
    }
    const ex = Math.max(i.excessFixed, (c * i.excessPct) / 100);
    c = Math.max(0, c - ex);
    steps.push({ step: `Less excess (${round(ex)})`, amount: round(c) });
    const cap = Math.min(i.limit, i.sumInsured);
    if (c > cap) {
      c = cap;
      steps.push({ step: `Capped at limit/sum insured (${cap})`, amount: c });
    }
    return {
      payable: round(c),
      steps,
      underinsured: ratio < 1,
      policyholderBears: round(i.loss - c),
      advice:
        ratio < 1
          ? `Underinsured by ${round((1 - ratio) * 100, 1)}%: the insured carries a proportion of every loss.`
          : "Adequately insured.",
      disclaimer: "TRAINING SIMULATION - educational figures, not financial/legal advice.",
    };
  },
});
