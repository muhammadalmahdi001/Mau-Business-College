import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { chi2sf } from "../../core/stats.mjs";
export default svc({
  id: "STL-104",
  lab: "STATLAB",
  title: "Chi-square goodness-of-fit with residual diagnosis",
  summary:
    "Tests whether observed category counts fit a claimed distribution (uniform or given proportions), checking the expected-count rule, adjusting degrees of freedom for estimated parameters and showing which categories drive the misfit through standardised residuals.",
  fields: [
    f("observed", "json", { Mon: 38, Tue: 22, Wed: 25, Thu: 20, Fri: 45 }),
    f("expectedProportions", "json", {}, "blank = uniform"),
    f("estimatedParameters", "number", 0),
    f("alpha", "number", 0.05),
  ],
  run(i) {
    const keys = Object.keys(i.observed),
      O = keys.map((k) => +i.observed[k]);
    need(
      keys.length >= 2 && O.every((v) => Number.isInteger(v) && v >= 0),
      "observed: >= 2 categories with whole-number counts",
    );
    const n = O.reduce((a, b) => a + b, 0);
    need(n >= 5, "total count too small");
    let P = Object.keys(i.expectedProportions || {}).length
      ? keys.map((k) => {
          need(i.expectedProportions[k] !== undefined, `missing proportion for ${k}`);
          return +i.expectedProportions[k];
        })
      : keys.map(() => 1 / keys.length);
    const sp = P.reduce((a, b) => a + b, 0);
    need(
      Math.abs(sp - 1) < 1e-6 || Math.abs(sp - 100) < 1e-6,
      "proportions must sum to 1 (or 100)",
    );
    P = P.map((p) => p / sp);
    const E = P.map((p) => p * n),
      chi = O.reduce((s, o, k) => s + (o - E[k]) ** 2 / E[k], 0),
      df = keys.length - 1 - i.estimatedParameters;
    need(df >= 1, "degrees of freedom < 1");
    const p = chi2sf(chi, df),
      small = E.filter((e) => e < 5).length;
    return {
      n,
      df,
      chiSquare: round(chi, 3),
      pValue: round(p, 5),
      reject: p < i.alpha,
      categories: keys.map((k, j) => ({
        category: k,
        observed: O[j],
        expected: round(E[j], 2),
        contribution: round((O[j] - E[j]) ** 2 / E[j], 3),
        standardisedResidual: round((O[j] - E[j]) / Math.sqrt(E[j] * (1 - P[j])), 2),
        flag:
          Math.abs((O[j] - E[j]) / Math.sqrt(E[j] * (1 - P[j]))) > 2 ? "significant deviation" : "",
      })),
      expectedCountRule: small
        ? `${small} categories have expected count < 5: merge categories or use an exact test`
        : "all expected counts >= 5: chi-square approximation is reliable",
      conclusion:
        p < i.alpha
          ? "Data do not fit the claimed distribution; the flagged categories drive the departure."
          : "No evidence against the claimed distribution (this does not prove it is true).",
    };
  },
});
