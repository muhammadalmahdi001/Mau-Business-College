import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-008",
  lab: "BNKLAB",
  title: "Teller cash balancing & end-of-day count",
  summary:
    "Totals counted denominations, computes expected till cash from opening float and system receipts/payments, classifies over/short against tolerance, and lists suspect transposition errors.",
  fields: [
    f(
      "counts",
      "json",
      { 1000: 12, 500: 20, 200: 25, 100: 40, 50: 30, 40: 10, 20: 25, 10: 50, 5: 40, 1: 100 },
      "denomination → pieces",
    ),
    f("openingFloat", "number", 20000),
    f("cashIn", "number", 185000),
    f("cashOut", "number", 120000),
    f("tolerance", "number", 50),
  ],
  run(i) {
    const rows = Object.entries(i.counts)
        .map(([d, c]) => {
          need(
            Number(d) > 0 && Number.isInteger(c) && c >= 0,
            `denomination ${d}: pieces must be a non-negative integer`,
          );
          return { denomination: Number(d), pieces: c, value: Number(d) * c };
        })
        .sort((a, b) => b.denomination - a.denomination),
      counted = sum(rows.map((r) => r.value)),
      expected = i.openingFloat + i.cashIn - i.cashOut,
      v = counted - expected;
    const hints = [];
    if (v !== 0) {
      if (Math.abs(v) % 9 === 0)
        hints.push("Variance divisible by 9: look for a digit transposition in a keyed amount");
      for (const r of rows)
        if (r.denomination === Math.abs(v))
          hints.push(
            `Variance equals one ${r.denomination} note: check for a mis-count or wrong-note payout`,
          );
      if (Math.abs(v) === 2 * rows.find((r) => Math.abs(v) / 2 === r.denomination)?.denomination)
        hints.push(
          "Variance is twice a denomination: a note may have been placed in the wrong pile (counted twice)",
        );
    }
    return {
      denominations: rows,
      counted,
      expected,
      variance: v,
      status:
        v === 0
          ? "BALANCED"
          : Math.abs(v) <= i.tolerance
            ? `${v > 0 ? "OVER" : "SHORT"} within tolerance (${i.tolerance})`
            : `${v > 0 ? "OVER" : "SHORT"} - INVESTIGATE and escalate to supervisor`,
      investigationHints: hints,
      procedure: [
        "Recount in front of a second person",
        "Re-check last 10 transactions against receipts",
        "Record variance in the cash-difference register",
      ],
    };
  },
});
