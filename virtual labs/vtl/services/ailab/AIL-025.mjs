import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-025",
  lab: "AILAB",
  title: "Bias & subgroup performance analysis",
  summary:
    "Computes per-group accuracy, selection rate, TPR/FPR; reports demographic-parity, equal-opportunity gaps and the four-fifths rule, with a plain-language fairness verdict and limitations.",
  fields: [
    f("records", "json", [
      ...Array.from({ length: 20 }, (_, k) => ({
        group: "A",
        y: k % 2,
        pred: k % 2 === 1 || k % 5 === 0 ? 1 : 0,
      })),
      ...Array.from({ length: 20 }, (_, k) => ({
        group: "B",
        y: k % 2,
        pred: k % 2 === 1 && k % 3 === 0 ? 1 : 0,
      })),
    ]),
    f("positiveOutcomeIsFavourable", "number", 1),
  ],
  run(i) {
    const G = {};
    i.records.forEach((r) => {
      need(
        r.group !== undefined && [0, 1].includes(r.y) && [0, 1].includes(r.pred),
        "each record needs group, y(0/1), pred(0/1)",
      );
      (G[r.group] ||= []).push(r);
    });
    need(Object.keys(G).length >= 2, "need at least two groups");
    const m = Object.fromEntries(
        Object.entries(G).map(([g, rs]) => {
          const tp = rs.filter((r) => r.y && r.pred).length,
            fn = rs.filter((r) => r.y && !r.pred).length,
            fp = rs.filter((r) => !r.y && r.pred).length,
            tn = rs.filter((r) => !r.y && !r.pred).length;
          return [
            g,
            {
              n: rs.length,
              accuracy: round((tp + tn) / rs.length, 3),
              selectionRate: round((tp + fp) / rs.length, 3),
              tpr: round(tp + fn ? tp / (tp + fn) : 0, 3),
              fpr: round(fp + tn ? fp / (fp + tn) : 0, 3),
            },
          ];
        }),
      ),
      v = Object.values(m),
      rng2 = (k) => Math.max(...v.map((x) => x[k])) - Math.min(...v.map((x) => x[k])),
      hi = Math.max(...v.map((x) => x.selectionRate)),
      ratio = hi ? Math.min(...v.map((x) => x.selectionRate)) / hi : 1,
      small = Object.entries(m)
        .filter(([, x]) => x.n < 30)
        .map(([g]) => g);
    return {
      groups: m,
      demographicParityGap: round(rng2("selectionRate"), 3),
      equalOpportunityGap: round(rng2("tpr"), 3),
      falsePositiveGap: round(rng2("fpr"), 3),
      disparateImpactRatio: round(ratio, 3),
      fourFifthsRulePass: ratio >= 0.8,
      verdict:
        ratio < 0.8 || rng2("tpr") > 0.1
          ? "Potential bias: selection or true-positive rates differ materially between groups. Investigate data, features and thresholds before deployment."
          : "No large gaps on these metrics (does not prove fairness).",
      limitations: [
        small.length &&
          `Groups ${small.join(", ")} have fewer than 30 records: estimates unreliable`,
        "Fairness metrics can conflict; choose the one that fits the harm being prevented",
        "Group labels must be collected lawfully and consensually",
      ].filter(Boolean),
    };
  },
});
