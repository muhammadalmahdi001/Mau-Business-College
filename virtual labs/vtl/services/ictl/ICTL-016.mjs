import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
export default svc({
  id: "ICTL-016",
  lab: "ICTL",
  title: "ICT procurement comparison matrix",
  summary:
    "Weighted-scoring evaluation of vendor options with mandatory gates, price normalisation and sensitivity (does the winner change if the price weight changes?).",
  fields: [
    f("criteria", "json", [
      { name: "Performance", weight: 30 },
      { name: "Support", weight: 20 },
      { name: "Warranty", weight: 10 },
      { name: "Price", weight: 40, type: "price" },
    ]),
    f("options", "json", [
      { name: "Vendor A", price: 95000, scores: { Performance: 5, Support: 3, Warranty: 4 } },
      { name: "Vendor B", price: 80000, scores: { Performance: 4, Support: 4, Warranty: 3 } },
      { name: "Vendor C", price: 60000, scores: { Performance: 2, Support: 2, Warranty: 2 } },
    ]),
    f("gates", "json", [{ criterion: "Performance", min: 3 }]),
  ],
  run(i) {
    need(
      Math.abs(sum(i.criteria.map((c) => c.weight)) - 100) < 1e-9,
      "Criteria weights must sum to 100",
    );
    const minP = Math.min(...i.options.map((o) => o.price));
    const score = (o, wAdj) =>
      sum(
        i.criteria.map((c) => {
          const w = wAdj ? wAdj(c) : c.weight;
          if (c.type === "price") return (((w * minP) / o.price) * 5) / 5;
          need(o.scores[c.name] >= 1 && o.scores[c.name] <= 5, `${o.name}/${c.name}: score 1-5`);
          return (w * o.scores[c.name]) / 5;
        }),
      );
    const rank = (adj) =>
        i.options
          .map((o) => ({
            name: o.name,
            price: o.price,
            gateFailures: i.gates
              .filter((g) => (o.scores[g.criterion] ?? 0) < g.min)
              .map((g) => `${g.criterion} < ${g.min}`),
            weighted: round(score(o, adj), 2),
          }))
          .map((r) => ({ ...r, eligible: !r.gateFailures.length }))
          .sort((a, b) => b.eligible - a.eligible || b.weighted - a.weighted),
      base = rank(),
      P = sum(i.criteria.filter((c) => c.type === "price").map((c) => c.weight)),
      P2 = Math.min(100, P + 20),
      shifted = rank((c) =>
        c.type === "price"
          ? P
            ? (c.weight * P2) / P
            : c.weight
          : (c.weight * (100 - P2)) / (100 - P || 1),
      );
    return {
      ranking: base,
      recommended: base.find((r) => r.eligible)?.name || "no eligible vendor",
      sensitivity: {
        priceWeightPlus20: shifted.find((r) => r.eligible)?.name,
        winnerStable: shifted.find((r) => r.eligible)?.name === base.find((r) => r.eligible)?.name,
      },
    };
  },
});
