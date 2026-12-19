import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "INS-022",
  lab: "INSLAB",
  title: "Claims reserving (chain-ladder)",
  summary:
    "From a cumulative paid-claims development triangle computes volume-weighted development factors, projects each origin year to ultimate and derives IBNR/outstanding reserves.",
  fields: [
    f("triangle", "json", [[1000, 1800, 2200, 2400], [1100, 2000, 2450], [1250, 2300], [1400]]),
    f("originLabels", "json", ["2023", "2024", "2025", "2026"]),
  ],
  run(i) {
    const T = i.triangle,
      n = T.length;
    need(
      n >= 2 && T.every((r, k) => r.length === n - k && r.every((x) => x > 0)),
      "triangle must be n rows of lengths n, n-1, …, 1 with positive cumulative values",
    );
    const f = [];
    for (let j = 0; j < n - 1; j++) {
      const rows = T.filter((r) => r.length > j + 1);
      f.push(sum(rows.map((r) => r[j + 1])) / sum(rows.map((r) => r[j])));
    }
    const rows = T.map((r, k) => {
      let u = r.at(-1);
      for (let j = r.length - 1; j < n - 1; j++) u *= f[j];
      return {
        origin: i.originLabels?.[k] ?? k + 1,
        paidToDate: r.at(-1),
        ultimate: round(u),
        reserve: round(u - r.at(-1)),
      };
    });
    return {
      developmentFactors: f.map((x, j) => ({ from: j + 1, to: j + 2, factor: round(x, 4) })),
      projections: rows,
      totalPaid: sum(rows.map((r) => r.paidToDate)),
      totalUltimate: round(sum(rows.map((r) => r.ultimate))),
      totalReserve: round(sum(rows.map((r) => r.reserve))),
      assumptions: [
        "Past development pattern persists",
        "No inflation/regime change",
        "Tail factor = 1.000 (no development after last observed year)",
        "Volume-weighted all-year factors",
      ],
      disclaimer: "TRAINING SIMULATION - synthetic triangle; reserving needs actuarial sign-off.",
    };
  },
});
