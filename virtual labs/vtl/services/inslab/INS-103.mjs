import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "INS-103",
  lab: "INSLAB",
  title: "Claims reserving: chain-ladder & Bornhuetter-Ferguson",
  summary:
    "Takes a cumulative claims development triangle, derives age-to-age factors, projects ultimate losses by chain-ladder and Bornhuetter-Ferguson (blending a prior loss ratio), and reports IBNR reserves per accident year.",
  fields: [
    f(
      "triangle",
      "json",
      [
        [1000, 1800, 2200, 2350],
        [1100, 2000, 2450, null],
        [1250, 2300, null, null],
        [1400, null, null, null],
      ],
      "cumulative paid by accident year (rows) and development age",
    ),
    f("earnedPremium", "json", [3000, 3300, 3700, 4200]),
    f("priorLossRatioPct", "number", 75),
  ],
  run(i) {
    const T = i.triangle,
      n = T.length;
    need(
      n >= 2 && T.every((r) => r.length === n) && i.earnedPremium.length === n,
      "square triangle with one premium per row",
    );
    const ldf = [];
    for (let j = 0; j < n - 1; j++) {
      const rows = T.filter((r) => r[j + 1] != null && r[j] != null);
      need(rows.length, "insufficient data");
      ldf.push(sum(rows.map((r) => r[j + 1])) / sum(rows.map((r) => r[j])));
    }
    const cdf = ldf.map((_, j) => ldf.slice(j).reduce((a, b) => a * b, 1)).concat(1),
      res = T.map((r, k) => {
        const last = n - 1 - k,
          paid = r[last],
          ultCL = paid * cdf[last],
          pct = 1 / cdf[last],
          prior = (i.earnedPremium[k] * i.priorLossRatioPct) / 100,
          ultBF = paid + prior * (1 - pct);
        return {
          accidentYear: k + 1,
          paidToDate: paid,
          cumulativeDevFactor: round(cdf[last], 4),
          pctDeveloped: round(pct * 100, 1),
          ultimateChainLadder: round(ultCL, 0),
          ibnrChainLadder: round(ultCL - paid, 0),
          ultimateBF: round(ultBF, 0),
          ibnrBF: round(ultBF - paid, 0),
          ultimateLossRatioCLPct: round((ultCL / i.earnedPremium[k]) * 100, 1),
        };
      });
    return {
      ageToAgeFactors: ldf.map((x) => round(x, 4)),
      cumulativeFactorsToUltimate: cdf.map((x) => round(x, 4)),
      byAccidentYear: res,
      totals: {
        paid: sum(res.map((r) => r.paidToDate)),
        ibnrChainLadder: sum(res.map((r) => r.ibnrChainLadder)),
        ibnrBF: sum(res.map((r) => r.ibnrBF)),
      },
      note: "Chain-ladder is unstable for immature years (it multiplies a small paid amount by a large factor): BF damps this with the prior. No tail factor beyond the last development age is assumed.",
    };
  },
});
