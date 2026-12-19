import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { solve, tcdf, ibeta, ols } from "../../core/stats.mjs";
const inv = (A) =>
  A.map((_, j) =>
    solve(
      A,
      A.map((_, i) => (i === j ? 1 : 0)),
    ),
  ).map((_, i, M) => M.map((c) => c[i])); // columns->rows
const r2of = (X, y) => {
  const b = ols(X, y),
    my = y.reduce((a, c) => a + c, 0) / y.length,
    sse = y.reduce((s, v, k) => s + (v - X[k].reduce((t, x, j) => t + x * b[j], 0)) ** 2, 0),
    sst = y.reduce((s, v) => s + (v - my) ** 2, 0);
  return { r2: 1 - sse / sst, sse, sst, b };
};
export default svc({
  id: "STL-105",
  lab: "STATLAB",
  title: "Multiple linear regression: coefficients, p-values, adjusted R², VIF & residual checks",
  summary:
    "Fits y on several predictors by least squares, reports standard errors, t-tests, overall F-test, R² and adjusted R², detects multicollinearity with variance-inflation factors and checks residuals for outliers and non-constant spread.",
  fields: [
    f("names", "json", ["studyHours", "attendance", "priorMarks"]),
    f("X", "json", []),
    f("y", "json", []),
    f("seed", "text", "mreg-1"),
  ],
  run(i) {
    let X = i.X,
      y = i.y;
    const p = i.names.length;
    if (!Array.isArray(X) || !X.length) {
      const r = rng(i.seed);
      X = [];
      y = [];
      for (let k = 0; k < 80; k++) {
        const s = r.int(2, 30),
          a = Math.min(100, 50 + s * 1.2 + r.norm() * 8),
          pm = r.int(30, 90);
        X.push([s, round(a, 1), pm]);
        y.push(8 + 1.1 * s + 0.12 * a + 0.35 * pm + r.norm() * 5);
      }
    }
    need(
      X.length === y.length &&
        X.length > p + 2 &&
        X.every((r) => r.length === p && r.every(Number.isFinite)),
      `X rows of ${p} numbers, more rows than predictors + 2`,
    );
    const D = X.map((r) => [1, ...r]),
      n = D.length,
      k = p + 1,
      fit = r2of(D, y),
      df = n - k,
      s2 = fit.sse / df,
      XtX = Array.from({ length: k }, (_, a) =>
        Array.from({ length: k }, (_, b) => D.reduce((s, r) => s + r[a] * r[b], 0)),
      ),
      cols = XtX.map((_, j) =>
        solve(
          XtX,
          XtX.map((_, i2) => (i2 === j ? 1 : 0)),
        ),
      ),
      se = cols.map((c, j) => Math.sqrt(s2 * c[j])),
      names = ["(intercept)", ...i.names];
    const adj = 1 - (1 - fit.r2) * ((n - 1) / df),
      F = fit.r2 / p / ((1 - fit.r2) / df),
      pF = ibeta(df / (df + p * F), df / 2, p / 2),
      vif = i.names.map((nm, j) => {
        const others = X.map((r) => [1, ...r.filter((_, c) => c !== j)]),
          yy = X.map((r) => r[j]);
        const rr = r2of(others, yy).r2;
        return {
          predictor: nm,
          vif: round(1 / (1 - rr), 2),
          concern: 1 / (1 - rr) > 10 ? "severe collinearity" : 1 / (1 - rr) > 5 ? "moderate" : "ok",
        };
      });
    const res = D.map((r, kk) => y[kk] - r.reduce((t, x, j) => t + x * fit.b[j], 0)),
      sd = Math.sqrt(s2),
      out = res
        .map((e, kk) => ({ row: kk + 1, residual: round(e, 2), standardised: round(e / sd, 2) }))
        .filter((o) => Math.abs(o.standardised) > 2.5),
      half = Math.floor(n / 2),
      ord = D.map((r, kk) => [fit.b.reduce((t, bj, j) => t + bj * r[j], 0), res[kk]]).sort(
        (a, b) => a[0] - b[0],
      ),
      v1 = ord.slice(0, half).reduce((s, x) => s + x[1] ** 2, 0) / half,
      v2 = ord.slice(-half).reduce((s, x) => s + x[1] ** 2, 0) / half;
    return {
      n,
      coefficients: names.map((nm, j) => {
        const t = fit.b[j] / se[j],
          pv = 2 * (1 - tcdf(Math.abs(t), df));
        return {
          term: nm,
          estimate: round(fit.b[j], 4),
          stdError: round(se[j], 4),
          t: round(t, 2),
          p: round(pv, 5),
          significant: pv < 0.05,
        };
      }),
      rSquared: round(fit.r2, 4),
      adjustedRSquared: round(adj, 4),
      residualStdError: round(sd, 3),
      fTest: { F: round(F, 2), df: [p, df], p: round(pF, 6) },
      vif,
      outliers: out,
      heteroscedasticityHint: {
        spreadRatioHighVsLowFitted: round(v2 / v1, 2),
        note:
          Math.max(v2 / v1, v1 / v2) > 3
            ? "residual spread differs a lot across fitted values: consider transforming y or robust errors"
            : "spread looks roughly constant",
      },
      warning:
        "Association is not causation; do not extrapolate beyond the observed predictor ranges.",
    };
  },
});
