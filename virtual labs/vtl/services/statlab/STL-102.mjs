import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { rank, ncdf, mean, variance, tcdf } from "../../core/stats.mjs";
export default svc({
  id: "STL-102",
  lab: "STATLAB",
  title: "Mann-Whitney U test (non-parametric) with effect size and t-test comparison",
  summary:
    "Compares two independent samples without assuming normality: ranks with tie handling, U statistics, tie-corrected z and p-value, rank-biserial effect size and probability of superiority, shown beside Welch's t-test so learners see when they disagree.",
  fields: [
    f("a", "json", [12, 15, 14, 10, 18, 60, 13, 16]),
    f("b", "json", [22, 25, 19, 28, 24, 31, 21, 26]),
    f("alpha", "number", 0.05),
  ],
  run(i) {
    const A = i.a.map(Number),
      B = i.b.map(Number);
    need(
      A.length >= 3 && B.length >= 3 && [...A, ...B].every(Number.isFinite),
      "each sample needs >= 3 numbers",
    );
    const n1 = A.length,
      n2 = B.length,
      N = n1 + n2,
      r = rank([...A, ...B]),
      R1 = r.slice(0, n1).reduce((a, b) => a + b, 0),
      U1 = R1 - (n1 * (n1 + 1)) / 2,
      U2 = n1 * n2 - U1,
      U = Math.min(U1, U2),
      cnt = {};
    r.forEach((v) => (cnt[v] = (cnt[v] || 0) + 1));
    const tie = Object.values(cnt).reduce((s, t) => s + (t ** 3 - t), 0),
      sigma = Math.sqrt(((n1 * n2) / 12) * (N + 1 - tie / (N * (N - 1)))),
      z = (Math.abs(U1 - (n1 * n2) / 2) - 0.5) / sigma,
      p = 2 * (1 - ncdf(z)),
      vA = variance(A) / n1,
      vB = variance(B) / n2,
      t = (mean(A) - mean(B)) / Math.sqrt(vA + vB),
      df = (vA + vB) ** 2 / (vA ** 2 / (n1 - 1) + vB ** 2 / (n2 - 1)),
      pt = 2 * (1 - tcdf(Math.abs(t), df)),
      rb = (2 * U1) / (n1 * n2) - 1;
    return {
      n: [n1, n2],
      rankSums: { a: R1, b: (N * (N + 1)) / 2 - R1 },
      U: { U1, U2, smaller: U },
      tiedValueGroups: Object.values(cnt).filter((c) => c > 1).length,
      z: round(z, 3),
      pMannWhitney: round(p, 5),
      rejectMW: p < i.alpha,
      rankBiserial: round(rb, 3),
      probabilityASmallerThanB: round(U2 / (n1 * n2), 3),
      medians: {
        a: round([...A].sort((x, y) => x - y)[Math.floor((n1 - 1) / 2)], 2),
        b: round([...B].sort((x, y) => x - y)[Math.floor((n2 - 1) / 2)], 2),
      },
      welch: { t: round(t, 3), df: round(df, 1), p: round(pt, 5), reject: pt < i.alpha },
      agree: p < i.alpha === pt < i.alpha,
      note: "Ranks limit the influence of outliers (e.g. the 60 in sample A inflates its mean and variance). Normal approximation is reasonable for n >= 8 per group; use exact tables for tiny samples.",
    };
  },
});
