import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "FSS-102",
  lab: "FSSLAB",
  title: "Customer cohort retention, churn & lifetime value",
  summary:
    "Builds a cohort retention matrix from per-customer purchase months, computes retention and churn curves, average revenue per customer, and discounted customer lifetime value from the observed retention tail.",
  fields: [
    f(
      "purchases",
      "json",
      [
        { c: "A", m: 0 },
        { c: "A", m: 1 },
        { c: "A", m: 2 },
        { c: "B", m: 0 },
        { c: "B", m: 1 },
        { c: "C", m: 0 },
        { c: "D", m: 1 },
        { c: "D", m: 2 },
        { c: "D", m: 3 },
        { c: "E", m: 1 },
        { c: "F", m: 2 },
        { c: "F", m: 3 },
        { c: "G", m: 2 },
      ],
      "customer, month index of purchase",
    ),
    f("revenuePerPurchase", "number", 1500),
    f("grossMarginPct", "number", 40),
    f("monthlyDiscountPct", "number", 1),
    f("horizonMonths", "number", 24),
  ],
  run(i) {
    need(i.purchases.length, "purchases required");
    const first = {},
      act = {};
    for (const p of i.purchases) {
      first[p.c] = Math.min(first[p.c] ?? Infinity, p.m);
      (act[p.c] ||= new Set()).add(p.m);
    }
    const M = Math.max(...i.purchases.map((p) => p.m)),
      cohorts = [...new Set(Object.values(first))].sort((a, b) => a - b),
      rows = cohorts.map((c0) => {
        const members = Object.keys(first).filter((k) => first[k] === c0),
          r = [];
        for (let a = 0; c0 + a <= M; a++)
          r.push(
            round((members.filter((k) => act[k].has(c0 + a)).length / members.length) * 100, 1),
          );
        return { cohortMonth: c0, customers: members.length, retentionPctByAge: r };
      }),
      maxAge = M,
      avg = Array.from({ length: maxAge + 1 }, (_, a) => {
        const cs = rows.filter((r) => r.retentionPctByAge[a] !== undefined),
          w = sum(cs.map((r) => r.customers));
        return w ? round(sum(cs.map((r) => r.retentionPctByAge[a] * r.customers)) / w, 1) : null;
      }),
      r = (() => {
        let atRisk = 0,
          kept = 0;
        for (const k of Object.keys(first))
          for (let a = 0; first[k] + a + 1 <= M; a++)
            if (act[k].has(first[k] + a)) {
              atRisk++;
              if (act[k].has(first[k] + a + 1)) kept++;
            }
        return atRisk ? kept / atRisk : 0;
      })(),
      d = i.monthlyDiscountPct / 100,
      margin = (i.revenuePerPurchase * i.grossMarginPct) / 100;
    let clv = 0,
      s = 1;
    for (let t = 0; t < i.horizonMonths; t++) {
      clv += (margin * s) / (1 + d) ** t;
      s *= r;
    }
    return {
      cohorts: rows,
      weightedAverageRetentionPctByAge: avg,
      monthlyChurnPctEstimate: round((1 - r) * 100, 1),
      monthlyRetentionUsed: round(r, 3),
      revenuePerCustomerObserved: round(
        (i.purchases.length * i.revenuePerPurchase) / Object.keys(first).length,
        0,
      ),
      expectedCustomerLifetimeMonths: r < 1 ? round(1 / (1 - r), 1) : null,
      customerLifetimeValue: round(clv, 0),
      assumption: `Retention beyond the observed window is extrapolated geometrically at ${round(r, 3)} per month: small cohorts make this noisy.`,
    };
  },
});
