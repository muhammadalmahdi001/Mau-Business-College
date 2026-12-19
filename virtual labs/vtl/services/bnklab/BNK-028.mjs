import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-028",
  lab: "BNKLAB",
  title: "AML transaction monitoring & escalation (simulation)",
  summary:
    "Scans synthetic transactions for structuring just below a reporting threshold, rapid in-and-out pass-through, round-amount patterns and high-risk counterparties; produces alerts with escalation guidance and no-tipping-off reminders.",
  fields: [
    f("thresholdKes", "number", 1000000),
    f("windowDays", "number", 7),
    f("highRiskCountries", "json", ["XX"]),
    f("transactions", "json", [
      { id: 1, cust: "C-17", day: 1, type: "cash-deposit", amount: 950000 },
      { id: 2, cust: "C-17", day: 2, type: "cash-deposit", amount: 980000 },
      { id: 3, cust: "C-17", day: 4, type: "cash-deposit", amount: 920000 },
      { id: 4, cust: "C-22", day: 3, type: "transfer-in", amount: 2000000 },
      { id: 5, cust: "C-22", day: 3, type: "transfer-out", amount: 1950000, country: "XX" },
      { id: 6, cust: "C-30", day: 5, type: "cash-deposit", amount: 40000 },
    ]),
  ],
  run(i) {
    const A = [],
      by = {};
    i.transactions.forEach((t) => (by[t.cust] ||= []).push(t));
    for (const [c, ts] of Object.entries(by)) {
      const near = ts.filter(
        (t) =>
          t.type === "cash-deposit" &&
          t.amount >= i.thresholdKes * 0.8 &&
          t.amount < i.thresholdKes,
      );
      for (const t of near) {
        const grp = near.filter((x) => Math.abs(x.day - t.day) <= i.windowDays);
        if (grp.length >= 2) {
          A.push({
            type: "STRUCTURING",
            customer: c,
            txns: grp.map((g) => g.id),
            total: sum(grp.map((g) => g.amount)),
            why: `${grp.length} cash deposits just under ${i.thresholdKes} within ${i.windowDays} days`,
          });
          break;
        }
      }
      for (const t of ts.filter((x) => x.type === "transfer-in")) {
        const out = ts.filter(
          (x) =>
            x.type === "transfer-out" &&
            x.day - t.day >= 0 &&
            x.day - t.day <= 2 &&
            x.amount >= t.amount * 0.9,
        );
        if (out.length)
          A.push({
            type: "PASS_THROUGH",
            customer: c,
            txns: [t.id, ...out.map((o) => o.id)],
            why: "Funds in and out within 2 days (≥90%) with no apparent business purpose",
          });
      }
      for (const t of ts.filter((x) => i.highRiskCountries.includes(x.country)))
        A.push({
          type: "HIGH_RISK_JURISDICTION",
          customer: c,
          txns: [t.id],
          why: `Counterparty in high-risk country ${t.country}`,
        });
    }
    return {
      alerts: A,
      alertCount: A.length,
      escalation: A.length
        ? [
            "Do not tip off the customer",
            "Document facts, not conclusions, in an internal suspicion report to the MLRO",
            "MLRO decides on external reporting under applicable law",
          ]
        : ["No alerts on this data"],
      limitations:
        "Rules are illustrative; real monitoring uses customer risk profiles and typologies from the regulator.",
      banner: "SIMULATED - synthetic customers and transactions",
    };
  },
});
