import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { mean, variance, median, ibeta, tcdf } from "../../core/stats.mjs";
const fsf = (F, d1, d2) => ibeta(d2 / (d2 + d1 * F), d2 / 2, d1 / 2),
  anova = (G) => {
    const all = G.flat(),
      gm = mean(all),
      k = G.length,
      N = all.length,
      ssb = G.reduce((s, g) => s + g.length * (mean(g) - gm) ** 2, 0),
      ssw = G.reduce((s, g) => s + g.reduce((t, x) => t + (x - mean(g)) ** 2, 0), 0),
      d1 = k - 1,
      d2 = N - k,
      F = ssb / d1 / (ssw / d2);
    return { ssb, ssw, d1, d2, F, p: fsf(F, d1, d2), eta2: ssb / (ssb + ssw) };
  };
export default svc({
  id: "STL-101",
  lab: "STATLAB",
  title: "One-way ANOVA with variance check and Bonferroni post-hoc tests",
  summary:
    "Tests whether several group means differ: ANOVA table, effect size (eta squared), Brown-Forsythe test for equal variances, and Welch pairwise comparisons with Bonferroni adjustment so the family-wise error is controlled.",
  fields: [
    f("groups", "json", {
      "Morning class": [62, 70, 68, 75, 71, 66, 73],
      "Afternoon class": [58, 64, 61, 67, 60, 65, 63],
      "Evening class": [72, 79, 81, 76, 84, 78, 80],
    }),
    f("alpha", "number", 0.05),
  ],
  run(i) {
    const names = Object.keys(i.groups),
      G = names.map((n) => i.groups[n].map(Number));
    need(
      G.length >= 3 && G.every((g) => g.length >= 2 && g.every(Number.isFinite)),
      "need >= 3 groups with >= 2 numbers each",
    );
    need(i.alpha > 0 && i.alpha < 1, "alpha in (0,1)");
    const A = anova(G),
      bf = anova(G.map((g) => g.map((x) => Math.abs(x - median(g))))),
      m = (G.length * (G.length - 1)) / 2,
      pairs = [];
    for (let a = 0; a < G.length; a++)
      for (let b = a + 1; b < G.length; b++) {
        const va = variance(G[a]) / G[a].length,
          vb = variance(G[b]) / G[b].length,
          t = (mean(G[a]) - mean(G[b])) / Math.sqrt(va + vb),
          df = (va + vb) ** 2 / (va ** 2 / (G[a].length - 1) + vb ** 2 / (G[b].length - 1)),
          p = 2 * (1 - tcdf(Math.abs(t), df));
        pairs.push({
          pair: `${names[a]} vs ${names[b]}`,
          meanDifference: round(mean(G[a]) - mean(G[b]), 2),
          welchT: round(t, 3),
          df: round(df, 1),
          pRaw: round(p, 5),
          pBonferroni: round(Math.min(1, p * m), 5),
          significant: Math.min(1, p * m) < i.alpha,
        });
      }
    return {
      descriptives: names.map((n, k) => ({
        group: n,
        n: G[k].length,
        mean: round(mean(G[k]), 2),
        sd: round(Math.sqrt(variance(G[k])), 2),
      })),
      anovaTable: {
        source: ["Between", "Within", "Total"],
        ss: [round(A.ssb, 2), round(A.ssw, 2), round(A.ssb + A.ssw, 2)],
        df: [A.d1, A.d2, A.d1 + A.d2],
        ms: [round(A.ssb / A.d1, 2), round(A.ssw / A.d2, 2), null],
        F: round(A.F, 3),
        p: round(A.p, 5),
      },
      reject: A.p < i.alpha,
      etaSquared: round(A.eta2, 3),
      effectSize: A.eta2 >= 0.14 ? "large" : A.eta2 >= 0.06 ? "medium" : "small",
      equalVariances: { brownForsytheF: round(bf.F, 3), p: round(bf.p, 4), ok: bf.p >= i.alpha },
      postHoc: pairs,
      interpretation:
        A.p < i.alpha
          ? "At least one mean differs; see significant pairs (Bonferroni-adjusted)."
          : "No evidence the means differ. Do not run post-hoc tests after a non-significant ANOVA.",
      caution:
        "Assumes independent observations and roughly normal residuals; if variances differ use Welch/Kruskal-Wallis.",
    };
  },
});
