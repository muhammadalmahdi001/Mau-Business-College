import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "FSS-101",
  lab: "FSSLAB",
  title: "Sales commission engine: tiered, accelerators, clawbacks & team split",
  summary:
    "Computes sales commissions under marginal tier rates, quota-attainment accelerators, a minimum-attainment gate, returns clawback and team-split rules, and reports cost of sales as a share of revenue.",
  fields: [
    f(
      "tiers",
      "json",
      [
        [0, 2],
        [500000, 3],
        [1000000, 4.5],
      ],
      "[from, ratePct] marginal bands",
    ),
    f("quota", "number", 800000),
    f("acceleratorAbovePct", "number", 100),
    f("acceleratorMultiplier", "number", 1.5),
    f("minAttainmentPct", "number", 50),
    f("clawbackWindowDays", "number", 60),
    f("sales", "json", [
      { rep: "Amina", revenue: 1200000, returns: 40000, returnsWithinWindow: true },
      { rep: "Brian", revenue: 400000, returns: 0 },
      { rep: "Chao", revenue: 820000, returns: 100000, returnsWithinWindow: false },
      { rep: "Dee", revenue: 300000, returns: 0 },
    ]),
    f("teamSplit", "json", { Amina: 0.6, Chao: 0.4 }, "optional bonus-pool split"),
  ],
  run(i) {
    need(i.tiers.length && i.quota > 0, "tiers and quota required");
    const T = [...i.tiers].sort((a, b) => a[0] - b[0]),
      base = (rev) => {
        let c = 0;
        for (let k = 0; k < T.length; k++) {
          const hi = k + 1 < T.length ? T[k + 1][0] : Infinity;
          if (rev > T[k][0]) c += (Math.min(rev, hi) - T[k][0]) * (T[k][1] / 100);
        }
        return c;
      },
      rows = i.sales.map((s) => {
        const net = s.revenue - (s.returnsWithinWindow ? s.returns : 0),
          att = (net / i.quota) * 100;
        if (att < i.minAttainmentPct)
          return {
            rep: s.rep,
            revenue: s.revenue,
            attainmentPct: round(att, 1),
            commission: 0,
            note: `below ${i.minAttainmentPct}% gate: no commission`,
          };
        const b = base(net),
          over = Math.max(0, net - (i.quota * i.acceleratorAbovePct) / 100),
          acc =
            over > 0
              ? (base(net) - base((i.quota * i.acceleratorAbovePct) / 100)) *
                (i.acceleratorMultiplier - 1)
              : 0,
          claw = s.returnsWithinWindow ? 0 : 0,
          total = b + acc;
        return {
          rep: s.rep,
          revenue: s.revenue,
          returnsClawedBack: s.returnsWithinWindow ? s.returns : 0,
          netRevenue: net,
          attainmentPct: round(att, 1),
          baseCommission: round(b, 0),
          acceleratorBonus: round(acc, 0),
          commission: round(total, 0),
          effectiveRatePct: round((total / net) * 100, 2),
          note:
            s.returns && !s.returnsWithinWindow
              ? `returns of ${s.returns} fall outside the ${i.clawbackWindowDays}-day window: no clawback`
              : "",
        };
      }),
      tot = sum(rows.map((r) => r.commission)),
      rev = sum(i.sales.map((s) => s.revenue));
    return {
      reps: rows,
      totalCommission: tot,
      totalRevenue: rev,
      costOfSalesPct: round((tot / rev) * 100, 2),
      teamPoolSplit: Object.entries(i.teamSplit).map(([r, w]) => ({
        rep: r,
        share: w,
        amount: round(tot * 0 + (rows.find((x) => x.rep === r)?.commission || 0) * w, 0),
      })),
      splitNote:
        "Team split shows each named rep's commission scaled by their split weight (shared-credit deals).",
    };
  },
});
