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
  id: "STL-015",
  lab: "STATLAB",
  title: "Hypothesis test selection & interpretation",
  summary:
    "One-sample, Welch two-sample or paired t-test with t, df, exact p-value, decision at α, Cohen's d and CI of the difference; states hypotheses and the method rationale.",
  fields: [
    f("test", "text", "welch", "one-sample | welch | paired"),
    f("a", "json", [78, 82, 69, 91, 85, 74, 88, 80, 77, 84]),
    f("b", "json", [70, 75, 66, 80, 72, 68, 79, 71, 65, 74]),
    f("mu0", "number", 75),
    f("alpha", "number", 0.05),
    f("tails", "text", "two", "two | greater | less"),
  ],
  run(i) {
    need(["two", "greater", "less"].includes(i.tails), "tails must be two|greater|less");
    const A = nums(i.a, "a");
    let t, df, diff, se, d, H0, label;
    if (i.test === "one-sample") {
      need(A.length >= 2, "need >= 2 values");
      se = sd(A) / Math.sqrt(A.length);
      diff = mean(A) - i.mu0;
      t = diff / se;
      df = A.length - 1;
      d = diff / sd(A);
      H0 = `μ = ${i.mu0}`;
      label = "One-sample t-test (σ unknown)";
    } else if (i.test === "paired") {
      const B = nums(i.b, "b");
      need(A.length === B.length && A.length >= 2, "paired samples must have equal length");
      const D = A.map((x, k) => x - B[k]);
      se = sd(D) / Math.sqrt(D.length);
      diff = mean(D);
      t = diff / se;
      df = D.length - 1;
      d = diff / sd(D);
      H0 = "mean paired difference = 0";
      label = "Paired t-test (dependent samples)";
    } else if (i.test === "welch") {
      const B = nums(i.b, "b");
      need(A.length >= 2 && B.length >= 2, "each group needs >= 2 values");
      const va = variance(A) / A.length,
        vb = variance(B) / B.length;
      se = Math.sqrt(va + vb);
      diff = mean(A) - mean(B);
      t = diff / se;
      df = (va + vb) ** 2 / (va ** 2 / (A.length - 1) + vb ** 2 / (B.length - 1));
      d = diff / Math.sqrt((variance(A) + variance(B)) / 2);
      H0 = "μ₁ = μ₂";
      label = "Welch two-sample t-test (unequal variances allowed)";
    } else need(false, "test must be one-sample, welch or paired");
    const p =
        i.tails === "two"
          ? 2 * (1 - tcdf(Math.abs(t), df))
          : i.tails === "greater"
            ? 1 - tcdf(t, df)
            : tcdf(t, df),
      tc = tinv(1 - i.alpha / 2, df);
    return {
      method: label,
      H0,
      H1: i.tails === "two" ? "not equal" : i.tails,
      estimate: round(diff, 4),
      standardError: round(se, 4),
      t: round(t, 4),
      df: round(df, 2),
      pValue: round(p, 6),
      alpha: i.alpha,
      decision: p < i.alpha ? "Reject H0" : "Fail to reject H0",
      cohensD: round(d, 3),
      effect:
        Math.abs(d) < 0.2
          ? "negligible"
          : Math.abs(d) < 0.5
            ? "small"
            : Math.abs(d) < 0.8
              ? "medium"
              : "large",
      ciDifference: [round(diff - tc * se, 3), round(diff + tc * se, 3)],
      plainLanguage:
        p < i.alpha
          ? "The data are unlikely under H0 at this significance level."
          : "The data are consistent with H0; this is not proof that H0 is true.",
    };
  },
});
