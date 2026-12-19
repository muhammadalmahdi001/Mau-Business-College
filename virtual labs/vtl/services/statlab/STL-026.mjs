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
  id: "STL-026",
  lab: "STATLAB",
  title: "Statistical assumption checks",
  summary:
    "Tests normality (skewness, excess kurtosis, Jarque-Bera), equality of variances (F test) and serial independence (Durbin-Watson) and says which parametric procedures remain appropriate.",
  fields: [
    f("sample1", "json", [78, 82, 69, 91, 85, 74, 88, 80, 77, 84, 79, 83]),
    f("sample2", "json", [70, 75, 66, 80, 72, 68, 79, 71, 65, 74, 120, 40]),
  ],
  run(i) {
    const chk = (d) => {
        const n = d.length,
          m = mean(d),
          s2 = sum(d.map((x) => (x - m) ** 2)) / n,
          sk = sum(d.map((x) => (x - m) ** 3)) / n / s2 ** 1.5,
          ku = sum(d.map((x) => (x - m) ** 4)) / n / s2 ** 2 - 3,
          jb = (n / 6) * (sk * sk + (ku * ku) / 4),
          p = chi2sf(jb, 2),
          dw = sum(d.slice(1).map((x, k) => (x - d[k]) ** 2)) / sum(d.map((x) => (x - m) ** 2));
        return {
          n,
          skewness: round(sk, 3),
          excessKurtosis: round(ku, 3),
          jarqueBera: round(jb, 3),
          normalityP: round(p, 4),
          normalAt05: p >= 0.05,
          durbinWatson: round(dw, 3),
          independence:
            dw < 1.5
              ? "possible positive autocorrelation"
              : dw > 2.5
                ? "possible negative autocorrelation"
                : "no strong serial correlation",
          caveat:
            n < 20 ? "Small n: normality tests have low power; also inspect a Q-Q plot" : undefined,
        };
      },
      a = nums(i.sample1, "sample1"),
      b = nums(i.sample2, "sample2");
    need(a.length >= 5 && b.length >= 5, "each sample needs >= 5 values");
    const F = variance(a) / variance(b),
      d1 = a.length - 1,
      d2 = b.length - 1,
      cdf = ibeta((d1 * F) / (d1 * F + d2), d1 / 2, d2 / 2),
      pF = 2 * Math.min(cdf, 1 - cdf);
    const A = chk(a),
      B = chk(b);
    return {
      sample1: A,
      sample2: B,
      equalVariance: { F: round(F, 3), p: round(pF, 4), equalAt05: pF >= 0.05 },
      recommendation:
        A.normalAt05 && B.normalAt05
          ? pF >= 0.05
            ? "Pooled/Welch t-test appropriate."
            : "Use Welch t-test (unequal variances)."
          : "Normality doubtful: use a non-parametric test (Mann-Whitney) or transform/bootstrapped inference.",
    };
  },
});
