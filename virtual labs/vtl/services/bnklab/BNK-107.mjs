import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "BNK-107",
  lab: "BNKLAB",
  title: "Depreciation methods & disposal gain/loss",
  summary:
    "Produces full schedules for straight-line, reducing-balance, sum-of-years-digits and units-of-production depreciation, compares carrying amounts year by year, and computes profit or loss on disposal at a chosen year and price.",
  fields: [
    f("cost", "number", 1200000),
    f("residual", "number", 120000),
    f("lifeYears", "number", 5),
    f("reducingRatePct", "number", 0),
    f("unitsPerYear", "json", [20000, 30000, 25000, 15000, 10000]),
    f("disposalYear", "number", 3),
    f("disposalProceeds", "number", 500000),
  ],
  run(i) {
    need(
      i.cost > 0 &&
        i.residual >= 0 &&
        i.residual < i.cost &&
        Number.isInteger(i.lifeYears) &&
        i.lifeYears >= 1 &&
        i.lifeYears <= 40,
      "cost>0, 0<=residual<cost, life 1-40 whole years",
    );
    need(i.unitsPerYear.length === i.lifeYears, "unitsPerYear needs one entry per year");
    const n = i.lifeYears,
      base = i.cost - i.residual,
      rate = i.reducingRatePct > 0 ? i.reducingRatePct / 100 : 1 - (i.residual / i.cost) ** (1 / n),
      syd = (n * (n + 1)) / 2,
      U = i.unitsPerYear.reduce((a, b) => a + b, 0),
      sched = (fn) => {
        let nbv = i.cost;
        return Array.from({ length: n }, (_, k) => {
          let d = fn(k, nbv);
          d = Math.min(d, nbv - i.residual);
          if (k === n - 1) d = nbv - i.residual;
          nbv -= d;
          return {
            year: k + 1,
            depreciation: round(d, 2),
            accumulated: round(i.cost - nbv, 2),
            carryingAmount: round(nbv, 2),
          };
        });
      },
      S = {
        "straight-line": sched(() => base / n),
        "reducing-balance": sched((k, nbv) => nbv * rate),
        "sum-of-years-digits": sched((k) => (base * (n - k)) / syd),
        "units-of-production": sched((k) => (base * i.unitsPerYear[k]) / U),
      };
    need(i.disposalYear >= 1 && i.disposalYear <= n, "disposalYear within life");
    return {
      reducingBalanceRatePctUsed: round(rate * 100, 2),
      schedules: S,
      disposal: Object.fromEntries(
        Object.entries(S).map(([m, s]) => {
          const nbv = s[i.disposalYear - 1].carryingAmount,
            g = i.disposalProceeds - nbv;
          return [
            m,
            {
              carryingAmountAtDisposal: nbv,
              proceeds: i.disposalProceeds,
              result: g >= 0 ? `GAIN ${round(g, 2)}` : `LOSS ${round(-g, 2)}`,
              gainOrLoss: round(g, 2),
            },
          ];
        }),
      ),
      observation:
        "Total depreciation is identical (cost - residual) under every method: methods only change timing, and therefore the profit reported in each year and the gain/loss at disposal. Tax depreciation rules may differ from accounting depreciation.",
    };
  },
});
