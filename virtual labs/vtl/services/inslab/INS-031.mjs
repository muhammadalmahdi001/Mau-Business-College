import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "INS-031",
  lab: "INSLAB",
  title: "Underwriting performance: loss, expense & combined ratios",
  summary:
    "Computes earned premium, incurred claims (paid + change in outstanding), loss/expense/combined ratios and underwriting result per class and in total, with interpretation.",
  fields: [
    f("classes", "json", [
      {
        name: "Motor",
        written: 8000000,
        unearnedOpen: 3500000,
        unearnedClose: 3800000,
        paid: 4600000,
        osOpen: 1200000,
        osClose: 1500000,
        commission: 800000,
        expenses: 900000,
      },
      {
        name: "Fire",
        written: 3000000,
        unearnedOpen: 1200000,
        unearnedClose: 1300000,
        paid: 700000,
        osOpen: 300000,
        osClose: 250000,
        commission: 300000,
        expenses: 350000,
      },
    ]),
  ],
  run(i) {
    const calc = (c) => {
      const earned = c.written + c.unearnedOpen - c.unearnedClose,
        inc = c.paid + c.osClose - c.osOpen,
        lr = inc / earned,
        er = (c.commission + c.expenses) / earned,
        cr = lr + er;
      return {
        class: c.name,
        earnedPremium: round(earned),
        incurredClaims: round(inc),
        lossRatioPct: round(lr * 100, 1),
        expenseRatioPct: round(er * 100, 1),
        combinedRatioPct: round(cr * 100, 1),
        underwritingResult: round(earned - inc - c.commission - c.expenses),
        verdict: cr < 0.95 ? "profitable" : cr <= 1 ? "marginal" : "loss-making underwriting",
      };
    };
    need(
      i.classes.every((c) => c.written > 0),
      "written premium must be > 0",
    );
    const tot = i.classes.reduce(
      (a, c) => {
        for (const k of Object.keys(c)) if (k !== "name") a[k] = (a[k] || 0) + c[k];
        return a;
      },
      { name: "TOTAL" },
    );
    return {
      classes: i.classes.map(calc),
      total: calc(tot),
      formulae: [
        "Earned = written + opening UPR − closing UPR",
        "Incurred = paid + closing OS − opening OS",
        "Combined = (incurred + commission + expenses) / earned",
      ],
      disclaimer: "TRAINING SIMULATION - synthetic portfolio.",
    };
  },
});
