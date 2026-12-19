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
  id: "STL-008",
  lab: "STATLAB",
  title: "Quartiles, percentiles & box-plot",
  summary:
    "Five-number summary, IQR, Tukey fences, flagged outliers, any requested percentile and a text box plot.",
  fields: [
    f("data", "json", [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 45]),
    f("percentile", "number", 90),
  ],
  run(i) {
    const d = nums(i.data),
      s = [...d].sort((a, b) => a - b),
      [q1, q2, q3] = [0.25, 0.5, 0.75].map((p) => quantile(d, p)),
      iqr = q3 - q1,
      lf = q1 - 1.5 * iqr,
      uf = q3 + 1.5 * iqr,
      min = Math.min(...s.filter((x) => x >= lf)),
      max = Math.max(...s.filter((x) => x <= uf));
    need(i.percentile >= 0 && i.percentile <= 100, "percentile 0-100");
    const sc = (v) => Math.round(((v - s[0]) / (s.at(-1) - s[0] || 1)) * 50);
    const line = Array(52).fill(" ");
    for (let k = sc(min); k <= sc(max); k++) line[k] = "-";
    line[sc(q1)] = "[";
    line[sc(q3)] = "]";
    line[sc(q2)] = "|";
    s.filter((x) => x < lf || x > uf).forEach((x) => (line[sc(x)] = "o"));
    return {
      n: d.length,
      fiveNumber: { min: s[0], q1, median: q2, q3, max: s.at(-1) },
      iqr,
      fences: { lower: lf, upper: uf },
      outliers: s.filter((x) => x < lf || x > uf),
      whiskers: [min, max],
      percentile: { p: i.percentile, value: round(quantile(d, i.percentile / 100), 3) },
      boxplot: line.join(""),
      method: "Linear interpolation (R type 7)",
    };
  },
});
