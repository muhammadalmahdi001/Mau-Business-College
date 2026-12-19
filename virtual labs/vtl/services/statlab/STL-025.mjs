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
  id: "STL-025",
  lab: "STATLAB",
  title: "Outlier investigation & sensitivity analysis",
  summary:
    "Flags outliers by IQR fences, z-score and robust MAD; shows how mean, SD and median change with/without them and recommends investigation before removal.",
  fields: [f("data", "json", [52, 55, 49, 61, 58, 53, 50, 57, 54, 148, 51, 56, 12])],
  run(i) {
    const d = nums(i.data);
    need(d.length >= 5, "need >= 5 values");
    const m = mean(d),
      s = sd(d),
      q1 = quantile(d, 0.25),
      q3 = quantile(d, 0.75),
      iqr = q3 - q1,
      md = median(d),
      mad = median(d.map((x) => Math.abs(x - md))) || 1e-9,
      flag = d
        .map((x, k) => ({
          index: k,
          value: x,
          iqr: x < q1 - 1.5 * iqr || x > q3 + 1.5 * iqr,
          z: round((x - m) / s, 2),
          zFlag: Math.abs((x - m) / s) > 3,
          robustZ: round((0.6745 * (x - md)) / mad, 2),
          madFlag: Math.abs((0.6745 * (x - md)) / mad) > 3.5,
        }))
        .filter((o) => o.iqr || o.zFlag || o.madFlag),
      out = new Set(flag.map((o) => o.index)),
      kept = d.filter((_, k) => !out.has(k));
    return {
      flagged: flag,
      withOutliers: { mean: round(m, 2), sd: round(s, 2), median: md },
      withoutOutliers:
        kept.length >= 2
          ? { mean: round(mean(kept), 2), sd: round(sd(kept), 2), median: median(kept) }
          : null,
      meanShift: kept.length >= 2 ? round(mean(kept) - m, 2) : null,
      note: "z-scores can mask outliers in small samples (they inflate SD); MAD is more reliable.",
      recommendation: flag.length
        ? "Investigate each flagged value (entry error? different population? genuine extreme?). Remove only with justification; otherwise report results both ways or use robust statistics."
        : "No outliers detected.",
    };
  },
});
