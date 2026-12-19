import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { mean, sd, median, quantile, tinv } from "../../core/stats.mjs";
const S = {
  mean,
  median,
  sd,
  "trimmed-mean-10%": (a) => {
    const s = [...a].sort((x, y) => x - y),
      c = Math.floor(s.length * 0.1);
    return mean(s.slice(c, s.length - c));
  },
};
export default svc({
  id: "STL-106",
  lab: "STATLAB",
  title: "Bootstrap confidence intervals for any statistic",
  summary:
    "Resamples your data with replacement (seeded, reproducible) to build percentile and bias-corrected intervals for the mean, median, SD or trimmed mean, compares with the classical t-interval and shows the bootstrap distribution.",
  fields: [
    f("data", "json", [12, 15, 14, 10, 18, 60, 13, 16, 11, 14, 17, 15]),
    f("statistic", "text", "median", "", Object.keys(S)),
    f("resamples", "number", 4000),
    f("confidencePct", "number", 95),
    f("seed", "text", "boot-1"),
  ],
  run(i) {
    const D = i.data.map(Number);
    need(D.length >= 5 && D.length <= 5000 && D.every(Number.isFinite), "5-5000 numbers");
    need(S[i.statistic], "unknown statistic");
    need(
      i.resamples >= 200 && i.resamples <= 20000 && i.confidencePct > 50 && i.confidencePct < 100,
      "resamples 200-20000, confidence 50-100",
    );
    const r = rng(i.seed),
      st = S[i.statistic],
      th = st(D),
      B = Array.from({ length: i.resamples }, () =>
        st(D.map(() => D[r.int(0, D.length - 1)])),
      ).sort((a, b) => a - b),
      a = (1 - i.confidencePct / 100) / 2,
      lo = quantile(B, a),
      hi = quantile(B, 1 - a),
      bias = mean(B) - th,
      tcrit = tinv(1 - a, D.length - 1),
      se = sd(D) / Math.sqrt(D.length),
      bins = 12,
      mn = B[0],
      mx = B.at(-1),
      w = (mx - mn) / bins || 1,
      hist = Array.from({ length: bins }, (_, k) => ({
        from: round(mn + k * w, 2),
        count: B.filter((v) => v >= mn + k * w && (k === bins - 1 ? v <= mx : v < mn + (k + 1) * w))
          .length,
      }));
    return {
      n: D.length,
      statistic: i.statistic,
      estimate: round(th, 4),
      bootstrap: {
        percentileInterval: [round(lo, 4), round(hi, 4)],
        bootstrapSE: round(sd(B), 4),
        bias: round(bias, 4),
        biasCorrectedInterval: [round(lo - bias, 4), round(hi - bias, 4)],
      },
      classicalTInterval:
        i.statistic === "mean"
          ? [round(mean(D) - tcrit * se, 4), round(mean(D) + tcrit * se, 4)]
          : "only defined for the mean",
      histogram: hist,
      intervalWidthRatioVsClassical:
        i.statistic === "mean" ? round((hi - lo) / (2 * tcrit * se), 2) : null,
      note: "The outlier (60) drags the mean far more than the median: compare statistics. Bootstrap needs data representative of the population; it cannot fix a biased sample or tiny n.",
    };
  },
});
