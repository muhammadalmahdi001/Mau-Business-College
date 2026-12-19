import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { rank, chi2sf, ncdf } from "../../core/stats.mjs";
export default svc({
  id: "STL-201",
  lab: "STATLAB",
  title: "Kruskal-Wallis H test with tie correction, effect size & Dunn post-hoc (Bonferroni)",
  summary:
    "Ranks all observations together, computes the Kruskal-Wallis H statistic with tie correction and its chi-square p-value, reports the epsilon-squared effect size and, when significant, runs Dunn pairwise comparisons with Bonferroni adjustment to show which groups differ: the non-parametric alternative to one-way ANOVA.",
  fields: [
    f("groups", "json", {
      "Method A": [6, 7, 8, 5, 9],
      "Method B": [10, 12, 11, 9, 13],
      "Method C": [3, 4, 5, 2, 6],
    }),
    f("alpha", "number", 0.05),
  ],
  run(i) {
    const names = Object.keys(i.groups);
    need(
      names.length >= 2 &&
        names.every(
          (k) =>
            Array.isArray(i.groups[k]) &&
            i.groups[k].length >= 2 &&
            i.groups[k].every(Number.isFinite),
        ),
      "two or more groups with >= 2 numbers each",
    );
    need(i.alpha > 0 && i.alpha < 1, "alpha 0-1");
    const all = names.flatMap((k) => i.groups[k]),
      N = all.length,
      r = rank(all),
      cnt = new Map();
    all.forEach((v) => cnt.set(v, (cnt.get(v) || 0) + 1));
    const tie = [...cnt.values()].reduce((s, t) => s + t ** 3 - t, 0),
      C = 1 - tie / (N ** 3 - N);
    need(C > 0, "all values identical: the test is undefined");
    let pos = 0;
    const R = names.map((k) => {
      const n = i.groups[k].length,
        rs = r.slice(pos, pos + n).reduce((a, b) => a + b, 0);
      pos += n;
      return { group: k, n, rankSum: round(rs, 2), meanRank: round(rs / n, 3) };
    });
    const H0 = (12 / (N * (N + 1))) * R.reduce((s, g) => s + g.rankSum ** 2 / g.n, 0) - 3 * (N + 1),
      H = H0 / C,
      df = names.length - 1,
      p = chi2sf(H, df);
    const pairs = [];
    if (names.length > 2) {
      const m = (names.length * (names.length - 1)) / 2,
        se2 = (N * (N + 1)) / 12 - tie / (12 * (N - 1));
      for (let a = 0; a < names.length; a++)
        for (let b = a + 1; b < names.length; b++) {
          const z =
              (R[a].rankSum / R[a].n - R[b].rankSum / R[b].n) /
              Math.sqrt(se2 * (1 / R[a].n + 1 / R[b].n)),
            pr = 2 * (1 - ncdf(Math.abs(z))),
            adj = Math.min(1, pr * m);
          pairs.push({
            pair: `${names[a]} vs ${names[b]}`,
            z: round(z, 3),
            pRaw: round(pr, 4),
            pBonferroni: round(adj, 4),
            significant: adj < i.alpha,
          });
        }
    }
    return {
      N,
      groups: R,
      H: round(H, 4),
      tieCorrection: round(C, 4),
      df,
      pValue: +p.toPrecision(4),
      significant: p < i.alpha,
      epsilonSquared: round(H / (N - 1), 4),
      effectSizeReading: H / (N - 1) < 0.06 ? "small" : H / (N - 1) < 0.14 ? "medium" : "large",
      dunnPostHoc: p < i.alpha ? pairs : "not run: omnibus test not significant",
      assumptions:
        "Independent groups, ordinal or continuous data, similar distribution shapes (otherwise the test compares stochastic dominance, not medians). Chi-square approximation is rough when any group has fewer than 5 values.",
    };
  },
});
