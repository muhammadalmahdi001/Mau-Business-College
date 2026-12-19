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
  id: "STL-006",
  lab: "STATLAB",
  title: "Measures of central tendency",
  summary:
    "Mean, median, mode(s), trimmed, geometric and harmonic means and weighted mean, plus advice on which average suits the data shape.",
  fields: [
    f("data", "json", [12, 15, 11, 18, 20, 14, 15, 22, 17, 15, 13, 19, 16, 95]),
    f("weights", "json", []),
  ],
  run(i) {
    const d = nums(i.data),
      n = d.length,
      cnt = {};
    d.forEach((x) => (cnt[x] = (cnt[x] || 0) + 1));
    const mx = Math.max(...Object.values(cnt)),
      modes =
        mx > 1
          ? Object.keys(cnt)
              .filter((k) => cnt[k] === mx)
              .map(Number)
          : [],
      m = mean(d),
      md = median(d),
      s = [...d].sort((a, b) => a - b),
      t = Math.floor(n * 0.1),
      skew = sum(d.map((x) => (x - m) ** 3)) / n / (sd(d, false) ** 3 || 1);
    const out = {
      n,
      mean: round(m, 3),
      median: md,
      modes: modes.length ? modes : "no mode",
      trimmedMean10: round(mean(s.slice(t, n - t)), 3),
      skewness: round(skew, 3),
      shape:
        Math.abs(skew) < 0.5
          ? "roughly symmetric"
          : skew > 0
            ? "right-skewed (mean > median)"
            : "left-skewed (mean < median)",
    };
    if (d.every((x) => x > 0)) {
      out.geometricMean = round(Math.exp(mean(d.map(Math.log))), 3);
      out.harmonicMean = round(n / sum(d.map((x) => 1 / x)), 3);
    }
    if (i.weights?.length) {
      const w = nums(i.weights, "weights");
      need(w.length === n, "weights must match data length");
      out.weightedMean = round(sum(d.map((x, k) => x * w[k])) / sum(w), 3);
    }
    out.recommendation =
      Math.abs(m - md) > 0.15 * Math.abs(md)
        ? "Mean and median differ markedly: report the median (resistant to outliers/skew)."
        : "Mean and median agree: the mean is appropriate.";
    return out;
  },
});
