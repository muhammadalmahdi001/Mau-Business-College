import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const quint = (vals, v, higherBetter) => {
  const s = [...vals].sort((a, b) => a - b),
    r = (s.filter((x) => x < v).length + s.filter((x) => x <= v).length) / 2 / s.length,
    sc = Math.min(5, Math.max(1, Math.ceil(r * 5 - 1e-9) || 1));
  return higherBetter ? sc : 6 - sc;
};
export default svc({
  id: "FSS-205",
  lab: "FSSLAB",
  title: "RFM customer segmentation: quintile scores, named segments & revenue concentration",
  summary:
    "Derives recency, frequency and monetary value for each customer from a transaction list, scores each dimension 1-5 by quintile rank, assigns named segments (champions, loyal, at risk, hibernating, new) with explicit rules and reports each segment's size and revenue share.",
  fields: [
    f("asOf", "text", "2026-10-30"),
    f("transactions", "json", [
      { customer: "Amina", date: "2026-10-20", amount: 12000 },
      { customer: "Amina", date: "2026-09-02", amount: 8000 },
      { customer: "Amina", date: "2026-07-15", amount: 15000 },
      { customer: "Brian", date: "2026-02-10", amount: 40000 },
      { customer: "Chao", date: "2026-10-27", amount: 3000 },
      { customer: "Dee", date: "2026-05-05", amount: 5000 },
      { customer: "Dee", date: "2026-03-01", amount: 4000 },
      { customer: "Eli", date: "2026-10-01", amount: 22000 },
      { customer: "Eli", date: "2026-09-15", amount: 18000 },
      { customer: "Eli", date: "2026-08-20", amount: 25000 },
      { customer: "Eli", date: "2026-07-01", amount: 9000 },
      { customer: "Fatma", date: "2025-12-12", amount: 2000 },
    ]),
  ],
  run(i) {
    const asOf = new Date(i.asOf + "T00:00:00Z");
    need(!isNaN(asOf) && i.transactions.length >= 5, "valid asOf date and >= 5 transactions");
    const C = new Map();
    for (const t of i.transactions) {
      const d = new Date(t.date + "T00:00:00Z");
      need(
        !isNaN(d) && t.amount > 0 && t.customer,
        "each transaction needs customer, valid date, amount > 0",
      );
      const c = C.get(t.customer) || { customer: t.customer, last: d, f: 0, m: 0, first: d };
      c.last = d > c.last ? d : c.last;
      c.first = d < c.first ? d : c.first;
      c.f++;
      c.m += t.amount;
      C.set(t.customer, c);
    }
    const L = [...C.values()].map((c) => ({
      customer: c.customer,
      recencyDays: Math.round((asOf - c.last) / 864e5),
      frequency: c.f,
      monetary: c.m,
      tenureDays: Math.round((asOf - c.first) / 864e5),
    }));
    need(L.length >= 5, "need >= 5 distinct customers for quintiles");
    const R = L.map((x) => x.recencyDays),
      Fq = L.map((x) => x.frequency),
      M = L.map((x) => x.monetary);
    for (const x of L) {
      x.R = quint(R, x.recencyDays, false);
      x.F = quint(Fq, x.frequency, true);
      x.M = quint(M, x.monetary, true);
      x.segment =
        x.R >= 4 && x.F >= 4 && x.M >= 4
          ? "Champion"
          : x.R >= 3 && x.F >= 3
            ? "Loyal"
            : x.R >= 4 && x.F <= 2 && x.tenureDays < 60
              ? "New customer"
              : x.R <= 2 && x.F >= 3
                ? "At risk (was valuable)"
                : x.R <= 2 && x.F <= 2
                  ? "Hibernating / lost"
                  : "Needs attention";
    }
    const tot = M.reduce((a, b) => a + b, 0),
      seg = [...new Set(L.map((x) => x.segment))]
        .map((s) => {
          const m = L.filter((x) => x.segment === s);
          return {
            segment: s,
            customers: m.length,
            revenue: m.reduce((a, b) => a + b.monetary, 0),
            revenueSharePct: round((m.reduce((a, b) => a + b.monetary, 0) / tot) * 100, 1),
            action: {
              Champion: "reward, ask for referrals",
              Loyal: "upsell, loyalty perks",
              "New customer": "onboarding follow-up",
              "At risk (was valuable)": "win-back call or offer now",
              "Hibernating / lost": "low-cost reactivation or stop spending",
              "Needs attention": "targeted nudge",
            }[s],
          };
        })
        .sort((a, b) => b.revenue - a.revenue);
    return {
      asOf: i.asOf,
      customers: L.length,
      totalRevenue: tot,
      segments: seg,
      customersScored: L.sort((a, b) => b.monetary - a.monetary).map((x) => ({
        customer: x.customer,
        recencyDays: x.recencyDays,
        frequency: x.frequency,
        monetary: x.monetary,
        rfm: `${x.R}${x.F}${x.M}`,
        segment: x.segment,
      })),
      top20PctCustomersRevenueSharePct: round(
        (L.slice(0, Math.max(1, Math.ceil(L.length * 0.2))).reduce((a, b) => a + b.monetary, 0) /
          tot) *
          100,
        1,
      ),
      note: "Recency is scored inversely (recent = 5). With few customers quintiles are coarse: use at least a few hundred for stable scoring.",
    };
  },
});
