import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "PAD-105",
  lab: "PADLAB",
  title: "Performance contract scoring: weighted targets with rating bands",
  summary:
    "Scores a performance contract by comparing actuals with targets per indicator (higher-is-better or lower-is-better), caps and weights each, applies rating bands, and flags indicators dragging the composite score.",
  fields: [
    f("indicators", "json", [
      { name: "Student pass rate %", weight: 30, target: 85, actual: 88, better: "higher" },
      { name: "Revenue collected (KES M)", weight: 25, target: 40, actual: 31, better: "higher" },
      { name: "Complaint resolution days", weight: 15, target: 5, actual: 4, better: "lower" },
      { name: "Budget absorption %", weight: 20, target: 95, actual: 82, better: "higher" },
      { name: "Audit queries unresolved", weight: 10, target: 0, actual: 2, better: "lower" },
    ]),
    f("capPct", "number", 120),
    f("bands", "json", [
      [90, "Excellent"],
      [75, "Very good"],
      [60, "Good"],
      [50, "Fair"],
      [0, "Poor"],
    ]),
  ],
  run(i) {
    need(
      Math.abs(sum(i.indicators.map((x) => x.weight)) - 100) < 1e-6,
      `weights must total 100 (now ${sum(i.indicators.map((x) => x.weight))})`,
    );
    const rows = i.indicators.map((x) => {
        let ach;
        if (x.better === "higher") ach = x.target === 0 ? 100 : (x.actual / x.target) * 100;
        else ach = x.actual === 0 ? i.capPct : x.target === 0 ? 0 : (x.target / x.actual) * 100;
        ach = Math.min(i.capPct, Math.max(0, ach));
        return {
          indicator: x.name,
          weight: x.weight,
          target: x.target,
          actual: x.actual,
          achievementPct: round(ach, 1),
          weightedScore: round((ach * x.weight) / 100, 2),
          lostVsTarget: round(((100 - Math.min(100, ach)) * x.weight) / 100, 2),
        };
      }),
      score = sum(rows.map((r) => r.weightedScore)),
      band = [...i.bands].sort((a, b) => b[0] - a[0]).find(([m]) => score >= m);
    return {
      compositeScore: round(score, 1),
      rating: band[1],
      indicators: rows,
      biggestDrags: [...rows]
        .sort((a, b) => b.lostVsTarget - a.lostVsTarget)
        .filter((r) => r.lostVsTarget > 0)
        .slice(0, 3)
        .map((r) => `${r.indicator} (-${r.lostVsTarget} pts)`),
      note: 'Zero-target "lower is better" indicators score 100 only at zero actual; weights and bands should come from the signed contract.',
    };
  },
});
