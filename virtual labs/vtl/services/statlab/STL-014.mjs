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
  id: "STL-014",
  lab: "STATLAB",
  title: "Confidence intervals & interpretation",
  summary:
    "Confidence interval for a mean (t) from raw data or summary statistics, or a proportion (Wilson and Wald); returns the correct interpretation and flags common misreadings.",
  fields: [
    f("kind", "text", "mean", "mean | proportion"),
    f("data", "json", [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 25, 14]),
    f("successes", "number", 45),
    f("n", "number", 120),
    f("confidencePct", "number", 95),
  ],
  run(i) {
    need(i.confidencePct > 50 && i.confidencePct < 100, "confidence 50-100");
    const a = 1 - i.confidencePct / 100;
    if (i.kind === "mean") {
      const d = nums(i.data),
        n = d.length;
      need(n >= 2, "need >= 2 observations");
      const m = mean(d),
        se = sd(d) / Math.sqrt(n),
        t = tinv(1 - a / 2, n - 1);
      return {
        n,
        mean: round(m, 4),
        standardError: round(se, 4),
        df: n - 1,
        tCritical: round(t, 4),
        marginOfError: round(t * se, 4),
        interval: [round(m - t * se, 3), round(m + t * se, 3)],
        interpretation: `We are ${i.confidencePct}% confident the true population mean lies in this interval: if we repeated the sampling many times, about ${i.confidencePct}% of such intervals would contain it.`,
        notThis:
          "It does NOT mean there is a 95% probability that a given interval contains the mean, nor that 95% of observations fall inside it.",
        assumption:
          n < 30
            ? "Small sample: data should be approximately normal (check STL-026)."
            : "Large sample: CLT applies.",
      };
    }
    need(i.kind === "proportion", "kind must be mean or proportion");
    need(i.n > 0 && i.successes >= 0 && i.successes <= i.n, "0 <= successes <= n");
    const z = ninv(1 - a / 2),
      p = i.successes / i.n,
      wald = z * Math.sqrt((p * (1 - p)) / i.n),
      den = 1 + (z * z) / i.n,
      c = (p + (z * z) / (2 * i.n)) / den,
      h = (z * Math.sqrt((p * (1 - p)) / i.n + (z * z) / (4 * i.n * i.n))) / den;
    return {
      sampleProportion: round(p, 4),
      wald: [round(Math.max(0, p - wald), 4), round(Math.min(1, p + wald), 4)],
      wilson: [round(c - h, 4), round(c + h, 4)],
      recommended: "Wilson (better coverage, especially for small n or extreme p)",
      interpretation: `We are ${i.confidencePct}% confident the population proportion lies within the Wilson interval.`,
    };
  },
});
