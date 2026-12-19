import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "INS-008",
  lab: "INSLAB",
  title: "Premium calculation engine (explicit assumptions)",
  summary:
    "Rate × sum insured with multiplicative rating factors, no-claims discount, loadings, expense/commission loading and statutory levies; every assumption is echoed in the output.",
  fields: [
    f("sumInsured", "number", 1500000),
    f("ratePerMille", "number", 28, "base rate per 1,000"),
    f("factors", "json", [
      { name: "Vehicle age 8-10 yrs", factor: 1.15 },
      { name: "Commercial use", factor: 1.2 },
    ]),
    f("ncdPct", "number", 20),
    f("loadingsPct", "json", [{ name: "Young driver", pct: 5 }]),
    f("commissionPct", "number", 10),
    f("levies", "json", [
      { name: "Training levy (assumed)", pct: 0.2 },
      { name: "Stamp duty (assumed flat)", flat: 40 },
    ]),
  ],
  run(i) {
    need(
      i.sumInsured > 0 && i.ratePerMille > 0 && i.ncdPct >= 0 && i.ncdPct <= 60,
      "sumInsured>0, rate>0, NCD 0-60",
    );
    const base = (i.sumInsured / 1000) * i.ratePerMille,
      rated = i.factors.reduce((v, x) => {
        need(x.factor > 0, `factor ${x.name} must be > 0`);
        return v * x.factor;
      }, base),
      ncd = rated * (i.ncdPct / 100),
      afterNcd = rated - ncd,
      load = sum(i.loadingsPct.map((l) => (afterNcd * l.pct) / 100)),
      net = afterNcd + load,
      comm = (net * i.commissionPct) / 100,
      lev = sum(i.levies.map((l) => (l.flat !== undefined ? l.flat : (net * l.pct) / 100)));
    return {
      baseNetPremium: round(base),
      steps: [
        { step: "After rating factors", amount: round(rated) },
        { step: `No-claims discount ${i.ncdPct}%`, amount: round(-ncd) },
        { step: "Loadings", amount: round(load) },
      ],
      netPremium: round(net),
      commission: round(comm),
      levies: i.levies.map((l) => ({
        name: l.name,
        amount: round(l.flat !== undefined ? l.flat : (net * l.pct) / 100),
      })),
      totalPayable: round(net + lev),
      effectiveRatePerMille: round(((net + lev) / i.sumInsured) * 1000, 3),
      assumptions: [
        "Rates, factors, NCD scale, loadings and levies are training values configured above",
        "Commission is paid out of net premium (not added to it)",
        "Rounding to 2 decimals at each reported line",
      ],
      disclaimer: "TRAINING SIMULATION - educational figures, not financial/legal advice.",
    };
  },
});
