import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
import * as S from "../../core/stats.mjs";
const {
  mean,
  sd,
  variance,
  median,
  quantile,
  nums,
  tcdf,
  tinv,
  ncdf,
  ninv,
  lgamma,
  chi2sf,
  ibeta,
  ols,
  pearson,
  rank,
} = S;
export default svc({
  id: "STL-007",
  lab: "STATLAB",
  title: "Measures of dispersion with working",
  summary:
    "Range, IQR, variance and standard deviation (sample and population) with step-by-step sums of squares, CV, MAD and standard error.",
  fields: [f("data", "json", [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 25, 14])],
  run(i) {
    const d = nums(i.data);
    need(d.length >= 2, "need at least 2 values");
    const m = mean(d),
      ss = sum(d.map((x) => (x - m) ** 2)),
      n = d.length;
    return {
      n,
      mean: round(m, 4),
      steps: {
        deviations: d.map((x) => round(x - m, 3)),
        sumOfSquares: round(ss, 4),
        sampleVarianceFormula: `${round(ss, 4)} / (${n} − 1)`,
        populationVarianceFormula: `${round(ss, 4)} / ${n}`,
      },
      range: Math.max(...d) - Math.min(...d),
      iqr: round(quantile(d, 0.75) - quantile(d, 0.25), 3),
      sampleVariance: round(ss / (n - 1), 4),
      sampleSd: round(Math.sqrt(ss / (n - 1)), 4),
      populationVariance: round(ss / n, 4),
      populationSd: round(Math.sqrt(ss / n), 4),
      coefficientOfVariationPct: round((Math.sqrt(ss / (n - 1)) / m) * 100, 2),
      meanAbsoluteDeviation: round(mean(d.map((x) => Math.abs(x - m))), 4),
      medianAbsoluteDeviation: round(median(d.map((x) => Math.abs(x - median(d)))), 4),
      standardError: round(Math.sqrt(ss / (n - 1)) / Math.sqrt(n), 4),
      guidance: "Use sample formulas when data are a sample of a larger population.",
    };
  },
});
