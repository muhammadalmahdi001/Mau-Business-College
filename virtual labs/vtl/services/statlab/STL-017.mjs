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
  id: "STL-017",
  lab: "STATLAB",
  title: "Simple linear regression",
  summary:
    "Least-squares line with slope/intercept standard errors, t-tests, R², residual standard error, residual table, and prediction with prediction interval plus extrapolation warning.",
  fields: [
    f("x", "json", [1, 2, 3, 4, 5, 6, 7, 8]),
    f("y", "json", [2.1, 3.9, 6.2, 7.8, 10.1, 12.2, 13.8, 16.1]),
    f("predictAt", "number", 10),
  ],
  run(i) {
    const x = nums(i.x, "x"),
      y = nums(i.y, "y");
    need(x.length === y.length && x.length >= 3, "equal length >= 3");
    const n = x.length,
      mx = mean(x),
      my = mean(y),
      sxx = sum(x.map((v) => (v - mx) ** 2)),
      b = sum(x.map((v, k) => (v - mx) * (y[k] - my))) / sxx,
      a = my - b * mx,
      res = y.map((v, k) => v - (a + b * x[k])),
      sse = sum(res.map((r) => r * r)),
      df = n - 2,
      s = Math.sqrt(sse / df),
      seb = s / Math.sqrt(sxx),
      sea = s * Math.sqrt(1 / n + (mx * mx) / sxx),
      r2 = 1 - sse / sum(y.map((v) => (v - my) ** 2)),
      tc = tinv(0.975, df),
      x0 = i.predictAt,
      yh = a + b * x0,
      pi = tc * s * Math.sqrt(1 + 1 / n + (x0 - mx) ** 2 / sxx),
      p = (t) => 2 * (1 - tcdf(Math.abs(t), df));
    return {
      equation: `y = ${round(a, 4)} + ${round(b, 4)}·x`,
      slope: {
        estimate: round(b, 4),
        se: round(seb, 4),
        t: round(b / seb, 3),
        p: round(p(b / seb), 6),
        ci95: [round(b - tc * seb, 4), round(b + tc * seb, 4)],
      },
      intercept: { estimate: round(a, 4), se: round(sea, 4), p: round(p(a / sea), 6) },
      rSquared: round(r2, 4),
      residualStdError: round(s, 4),
      df,
      prediction: {
        x: x0,
        yHat: round(yh, 4),
        predictionInterval95: [round(yh - pi, 3), round(yh + pi, 3)],
        extrapolation:
          x0 < Math.min(...x) || x0 > Math.max(...x)
            ? "x is outside the observed range: prediction is extrapolation and unreliable"
            : null,
      },
      residuals: res.map((r, k) => ({
        x: x[k],
        y: y[k],
        fitted: round(a + b * x[k], 3),
        residual: round(r, 3),
      })),
    };
  },
});
