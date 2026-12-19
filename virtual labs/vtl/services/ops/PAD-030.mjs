import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha } from "../../core/util.mjs";
export default svc({
  id: "PAD-030",
  lab: "PADLAB",
  title: "Results framework: indicator performance & RAG status",
  summary:
    'Computes achievement of each indicator from baseline to target (handling "lower is better" indicators), compares with elapsed time for a RAG rating and aggregates by outcome.',
  fields: [
    f("elapsedPct", "number", 60, "% of programme period elapsed"),
    f("indicators", "json", [
      {
        id: "I1",
        outcome: "Access",
        name: "Households with piped water (%)",
        baseline: 40,
        target: 70,
        actual: 58,
        direction: "up",
      },
      {
        id: "I2",
        outcome: "Access",
        name: "Average distance to water point (km)",
        baseline: 3.5,
        target: 1,
        actual: 2.9,
        direction: "down",
      },
      {
        id: "I3",
        outcome: "Quality",
        name: "Complaints resolved in 14 days (%)",
        baseline: 30,
        target: 90,
        actual: 35,
        direction: "up",
      },
      {
        id: "I4",
        outcome: "Quality",
        name: "Service charter published",
        baseline: 0,
        target: 1,
        actual: 1,
        direction: "up",
      },
    ]),
  ],
  run(i) {
    need(i.elapsedPct >= 0 && i.elapsedPct <= 100, "elapsedPct 0-100");
    const rows = i.indicators.map((x) => {
        need(x.target !== x.baseline, `${x.id}: target equals baseline`);
        const prog = ((x.actual - x.baseline) / (x.target - x.baseline)) * 100,
          expected = i.elapsedPct,
          ratio = expected ? prog / expected : prog >= 0 ? 1 : 0;
        return {
          id: x.id,
          outcome: x.outcome,
          indicator: x.name,
          baseline: x.baseline,
          target: x.target,
          actual: x.actual,
          achievementPct: round(prog, 1),
          expectedPct: expected,
          rag: prog >= 100 || ratio >= 0.9 ? "GREEN" : ratio >= 0.6 ? "AMBER" : "RED",
          note: prog < 0 ? "Regression from baseline" : prog > 100 ? "Target exceeded" : undefined,
        };
      }),
      by = {};
    rows.forEach((r) => (by[r.outcome] ||= []).push(r.achievementPct));
    return {
      indicators: rows,
      byOutcome: Object.entries(by).map(([o, v]) => ({
        outcome: o,
        averageAchievementPct: round(mean(v), 1),
        indicators: v.length,
      })),
      overall: {
        green: rows.filter((r) => r.rag === "GREEN").length,
        amber: rows.filter((r) => r.rag === "AMBER").length,
        red: rows.filter((r) => r.rag === "RED").length,
      },
      managementAction: rows
        .filter((r) => r.rag === "RED")
        .map((r) => `${r.id}: corrective action plan required`),
      banner: "Synthetic programme data - not an official government system",
    };
  },
});
