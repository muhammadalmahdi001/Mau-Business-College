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
  id: "STL-016",
  lab: "STATLAB",
  title: "Correlation analysis",
  summary:
    "Pearson and Spearman correlation with r², significance test (t, p), strength label and cautions on outliers, non-linearity and causation.",
  fields: [
    f("x", "json", [2, 4, 5, 7, 8, 10, 11, 13, 15, 40]),
    f("y", "json", [10, 14, 15, 20, 22, 26, 27, 33, 36, 30]),
  ],
  run(i) {
    const x = nums(i.x, "x"),
      y = nums(i.y, "y");
    need(x.length === y.length && x.length >= 3, "x and y need equal length >= 3");
    const n = x.length,
      r = pearson(x, y),
      rs = pearson(rank(x), rank(y)),
      tt = (q) => (q * Math.sqrt(n - 2)) / Math.sqrt(1 - q * q),
      pv = (q) => (Math.abs(q) === 1 ? 0 : 2 * (1 - tcdf(Math.abs(tt(q)), n - 2))),
      lab = (q) =>
        (Math.abs(q) < 0.3 ? "weak" : Math.abs(q) < 0.7 ? "moderate" : "strong") +
        (q >= 0 ? " positive" : " negative");
    return {
      n,
      pearson: { r: round(r, 4), rSquared: round(r * r, 4), p: round(pv(r), 6), strength: lab(r) },
      spearman: { rho: round(rs, 4), p: round(pv(rs), 6), strength: lab(rs) },
      outlierWarning:
        Math.abs(r - rs) > 0.15
          ? "Pearson and Spearman differ markedly: look for outliers or a non-linear monotone relationship (plot the data)."
          : null,
      caution: "Correlation does not imply causation; r measures linear association only.",
    };
  },
});
