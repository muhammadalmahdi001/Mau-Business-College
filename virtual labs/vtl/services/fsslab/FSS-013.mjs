import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "FSS-013",
  lab: "FSSLAB",
  title: "Cost-of-credit & fee disclosure calculator (APR)",
  summary:
    "Computes instalment, total cost of credit and the true annual percentage rate (IRR including upfront fees) so the adviser can disclose quoted vs effective cost; checks the disclosure checklist.",
  fields: [
    f("amount", "number", 200000),
    f("nominalRatePct", "number", 10),
    f("months", "number", 12),
    f("upfrontFees", "json", [
      { name: "Processing fee", amount: 3000 },
      { name: "Insurance", amount: 2000 },
    ]),
    f("monthlyFee", "number", 150),
    f("disclosed", "json", ["nominalRate", "totalRepayable"]),
  ],
  run(i) {
    need(i.amount > 0 && i.months >= 1, "amount>0, months>=1");
    const r = i.nominalRatePct / 1200,
      inst = r === 0 ? i.amount / i.months : (i.amount * r) / (1 - (1 + r) ** -i.months),
      fees = sum(i.upfrontFees.map((x) => x.amount)),
      pay = inst + i.monthlyFee,
      net = i.amount - fees;
    let lo = 0,
      hi = 3;
    for (let k = 0; k < 200; k++) {
      const mid = (lo + hi) / 2,
        pv = sum(Array.from({ length: i.months }, (_, t) => pay / (1 + mid) ** (t + 1)));
      pv > net ? (lo = mid) : (hi = mid);
    }
    const apr = ((1 + lo) ** 12 - 1) * 100,
      total = pay * i.months + fees,
      REQ = [
        "nominalRate",
        "apr",
        "totalRepayable",
        "allFees",
        "repaymentSchedule",
        "coolingOffRight",
        "defaultConsequences",
      ],
      missing = REQ.filter((x) => !i.disclosed.includes(x));
    return {
      monthlyPayment: round(pay),
      nominalRatePct: i.nominalRatePct,
      effectiveAprPct: round(apr, 2),
      amountActuallyReceived: round(net),
      totalRepayable: round(total),
      totalCostOfCredit: round(total - i.amount),
      feeShareOfCostPct: round(((fees + i.monthlyFee * i.months) / (total - i.amount)) * 100, 1),
      disclosureChecklist: {
        required: REQ,
        provided: i.disclosed.filter((x) => REQ.includes(x)),
        missing,
        compliant: missing.length === 0,
      },
      advice: missing.length
        ? `Disclose before the customer signs: ${missing.join(", ")}`
        : "All items disclosed.",
      disclaimer: "TRAINING SIMULATION - not financial advice.",
    };
  },
});
