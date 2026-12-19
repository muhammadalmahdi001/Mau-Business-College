import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { ncdf, chi2sf } from "../../core/stats.mjs";
import { inv, T, mul } from "../../core/lib/mat.mjs";
const sig = (z) => 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, z))));
export default svc({
  id: "STL-204",
  lab: "STATLAB",
  title:
    "Logistic regression by IRLS: odds ratios, Wald tests, likelihood-ratio test & classification table",
  summary:
    "Fits a binary logistic regression with Newton-Raphson / iteratively reweighted least squares, reports coefficients with standard errors from the observed information, Wald z and p-values, odds ratios with 95% intervals, the log-likelihood, the likelihood-ratio test against the null, McFadden R-squared and a confusion matrix, and detects complete separation.",
  fields: [
    f("names", "json", ["studyHours", "attendancePct"]),
    f("data", "json", []),
    f("threshold", "number", 0.5),
    f("seed", "text", "lg-1"),
  ],
  run(i) {
    const d = i.names.length;
    let rows = i.data;
    if (!Array.isArray(rows) || !rows.length) {
      const r = rng(i.seed);
      rows = Array.from({ length: 200 }, () => {
        const h = 6 * r(),
          a = 50 + 50 * r(),
          z = -5 + 0.7 * h + 0.03 * a,
          y = r() < sig(z) ? 1 : 0;
        return [+h.toFixed(2), +a.toFixed(1), y];
      });
    }
    need(
      rows.length >= 10 * (d + 1) &&
        rows.every(
          (r) => r.length === d + 1 && r.every(Number.isFinite) && (r[d] === 0 || r[d] === 1),
        ),
      `rows of ${d} predictors + outcome 0/1, at least ${10 * (d + 1)} rows`,
    );
    const n = rows.length,
      X = rows.map((r) => [1, ...r.slice(0, d)]),
      y = rows.map((r) => r[d]);
    need(y.some((v) => v) && y.some((v) => !v), "outcome has only one class");
    let b = Array(d + 1).fill(0),
      it = 0,
      conv = false;
    for (; it < 50; it++) {
      const p = X.map((r) => sig(r.reduce((s, v, j) => s + v * b[j], 0))),
        g = Array.from({ length: d + 1 }, (_, j) =>
          X.reduce((s, r, k) => s + r[j] * (y[k] - p[k]), 0),
        ),
        H = Array.from({ length: d + 1 }, (_, a) =>
          Array.from({ length: d + 1 }, (_, c) =>
            X.reduce((s, r, k) => s + r[a] * r[c] * p[k] * (1 - p[k]), 0),
          ),
        ),
        step = mul(
          inv(H),
          g.map((v) => [v]),
        ).map((r) => r[0]);
      b = b.map((v, j) => v + step[j]);
      if (Math.max(...step.map(Math.abs)) < 1e-9) {
        conv = true;
        it++;
        break;
      }
      if (b.some((v) => Math.abs(v) > 25)) break;
    }
    const p = X.map((r) => sig(r.reduce((s, v, j) => s + v * b[j], 0))),
      ll = p.reduce((s, q, k) => s + (y[k] ? Math.log(q || 1e-300) : Math.log(1 - q || 1e-300)), 0),
      pbar = y.reduce((a, c) => a + c, 0) / n,
      ll0 = n * (pbar * Math.log(pbar) + (1 - pbar) * Math.log(1 - pbar)),
      H = Array.from({ length: d + 1 }, (_, a) =>
        Array.from({ length: d + 1 }, (_, c) =>
          X.reduce((s, r, k) => s + r[a] * r[c] * p[k] * (1 - p[k]), 0),
        ),
      ),
      C = inv(H),
      nm = ["intercept", ...i.names];
    const sep = b.some((v) => Math.abs(v) > 20) || !conv;
    const tp = p.filter((q, k) => q >= i.threshold && y[k]).length,
      fp = p.filter((q, k) => q >= i.threshold && !y[k]).length,
      fn = p.filter((q, k) => q < i.threshold && y[k]).length,
      tn = n - tp - fp - fn,
      lr = 2 * (ll - ll0);
    return {
      observations: n,
      converged: conv,
      iterations: it,
      separationWarning: sep
        ? "coefficients are huge or the fit did not converge: complete or quasi-separation, so estimates are not trustworthy"
        : null,
      coefficients: nm.map((nme, j) => {
        const se = Math.sqrt(C[j][j]),
          z = b[j] / se;
        return {
          term: nme,
          estimate: round(b[j], 4),
          stdError: round(se, 4),
          waldZ: round(z, 3),
          pValue: +(2 * (1 - ncdf(Math.abs(z)))).toPrecision(3),
          oddsRatio: round(Math.exp(b[j]), 4),
          oddsRatioCI95: [
            round(Math.exp(b[j] - 1.96 * se), 3),
            round(Math.exp(b[j] + 1.96 * se), 3),
          ],
        };
      }),
      logLikelihood: round(ll, 3),
      nullLogLikelihood: round(ll0, 3),
      likelihoodRatioChi2: round(lr, 3),
      lrPValue: +chi2sf(lr, d).toPrecision(3),
      mcFaddenR2: round(1 - ll / ll0, 4),
      confusion: { tp, fp, fn, tn },
      accuracyPct: round(((tp + tn) / n) * 100, 1),
      sensitivityPct: round((tp / (tp + fn || 1)) * 100, 1),
      specificityPct: round((tn / (tn + fp || 1)) * 100, 1),
      scoreEquationCheck: nm.map((_, j) =>
        round(
          X.reduce((s, r, k) => s + r[j] * (y[k] - p[k]), 0),
          6,
        ),
      ),
      reading:
        "An odds ratio of 1.5 means each unit increase multiplies the odds of the outcome by 1.5 (not the probability). The score equations (sum of x*(y-p)) must be ~0 at the maximum-likelihood solution.",
    };
  },
});
