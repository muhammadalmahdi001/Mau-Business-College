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
  id: "STL-010",
  lab: "STATLAB",
  title: "Cross-tabulation & chi-square test of independence",
  summary:
    "From a contingency table computes row/column percentages, expected counts, chi-square, df, p-value, Cramér's V and warns when expected counts are too small.",
  fields: [
    f("rowLabels", "json", ["Male", "Female"]),
    f("colLabels", "json", ["Pass", "Fail"]),
    f("counts", "json", [
      [48, 12],
      [40, 25],
    ]),
  ],
  run(i) {
    const T = i.counts;
    need(
      T.length >= 2 &&
        T.every(
          (r) =>
            r.length === T[0].length &&
            r.length >= 2 &&
            r.every((x) => Number.isFinite(x) && x >= 0),
        ),
      "counts must be a rectangular matrix >= 2x2 of non-negative numbers",
    );
    const R = T.map(sum),
      C = T[0].map((_, c) => sum(T.map((r) => r[c]))),
      N = sum(R),
      E = T.map((r, a) => r.map((_, b) => (R[a] * C[b]) / N)),
      chi = sum(T.flatMap((r, a) => r.map((o, b) => (o - E[a][b]) ** 2 / E[a][b]))),
      df = (T.length - 1) * (T[0].length - 1),
      p = chi2sf(chi, df),
      v = Math.sqrt(chi / (N * Math.min(T.length - 1, T[0].length - 1))),
      low = E.flat().filter((e) => e < 5).length;
    return {
      total: N,
      rowPct: T.map((r, a) => r.map((o) => round((o / R[a]) * 100, 1))),
      colPct: T.map((r) => r.map((o, b) => round((o / C[b]) * 100, 1))),
      expected: E.map((r) => r.map((x) => round(x, 2))),
      chiSquare: round(chi, 4),
      df,
      pValue: round(p, 5),
      significantAt05: p < 0.05,
      cramersV: round(v, 3),
      effect: v < 0.1 ? "negligible" : v < 0.3 ? "small" : v < 0.5 ? "medium" : "large",
      warning: low
        ? `${low} cell(s) have expected count < 5: chi-square approximation unreliable (use Fisher's exact test or merge categories)`
        : undefined,
      interpretation:
        p < 0.05
          ? "Evidence of an association between the variables."
          : "No statistically significant association detected.",
    };
  },
});
