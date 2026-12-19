import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "FSS-025",
  lab: "FSSLAB",
  title: "Sales pipeline value & forecast",
  summary:
    "Applies stage probabilities to open deals for a weighted pipeline, forecasts by close month, measures coverage against target and flags stale or past-due deals.",
  fields: [
    f("asOf", "text", "2026-10-24"),
    f("target", "number", 2000000),
    f("stageProb", "json", { Lead: 0.1, Qualified: 0.25, Proposal: 0.5, Negotiation: 0.75 }),
    f("deals", "json", [
      {
        id: "D1",
        stage: "Proposal",
        value: 800000,
        close: "2026-11-15",
        lastActivity: "2026-10-20",
      },
      {
        id: "D2",
        stage: "Negotiation",
        value: 600000,
        close: "2026-10-30",
        lastActivity: "2026-10-22",
      },
      {
        id: "D3",
        stage: "Qualified",
        value: 1200000,
        close: "2026-12-10",
        lastActivity: "2026-09-01",
      },
      { id: "D4", stage: "Lead", value: 300000, close: "2026-10-01", lastActivity: "2026-10-10" },
    ]),
    f("staleDays", "number", 21),
  ],
  run(i) {
    const now = Date.parse(i.asOf),
      day = 864e5;
    const rows = i.deals.map((d) => {
        const p = i.stageProb[d.stage];
        need(p !== undefined, `${d.id}: unknown stage ${d.stage}`);
        const idle = Math.floor((now - Date.parse(d.lastActivity)) / day),
          over = Date.parse(d.close) < now;
        return {
          id: d.id,
          stage: d.stage,
          value: d.value,
          probability: p,
          weighted: round(d.value * p),
          closeMonth: d.close.slice(0, 7),
          idleDays: idle,
          flags: [
            idle > i.staleDays && "stale: no activity",
            over && "close date passed: update or close-lost",
          ].filter(Boolean),
        };
      }),
      months = {};
    rows.forEach((r) => (months[r.closeMonth] = (months[r.closeMonth] || 0) + r.weighted));
    const raw = sum(rows.map((r) => r.value)),
      wt = sum(rows.map((r) => r.weighted));
    return {
      deals: rows,
      rawPipeline: raw,
      weightedPipeline: round(wt),
      coverageRatio: round(raw / i.target, 2),
      weightedCoveragePct: round((wt / i.target) * 100, 1),
      forecastByMonth: Object.entries(months)
        .sort()
        .map(([m, v]) => ({ month: m, weighted: round(v) })),
      health:
        raw / i.target >= 3
          ? "healthy (≥3× coverage)"
          : raw / i.target >= 2
            ? "adequate"
            : "thin pipeline: prospect more",
      needsAttention: rows.filter((r) => r.flags.length).map((r) => r.id),
    };
  },
});
