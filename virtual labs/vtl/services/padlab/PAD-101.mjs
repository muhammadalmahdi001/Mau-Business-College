import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "PAD-101",
  lab: "PADLAB",
  title: "Budget execution: variance analysis, absorption rate & virement check",
  summary:
    "Compares approved budget, commitments and actual expenditure per vote head, computes variance, absorption and projected year-end outturn, flags over-commitment and tests whether a proposed virement stays within the allowed share of the source vote.",
  fields: [
    f("monthsElapsed", "number", 8),
    f("lines", "json", [
      { vote: "Salaries", budget: 12000000, committed: 0, actual: 8100000 },
      { vote: "Training", budget: 2000000, committed: 600000, actual: 700000 },
      { vote: "Utilities", budget: 1500000, committed: 0, actual: 1250000 },
      { vote: "Repairs", budget: 900000, committed: 300000, actual: 200000 },
    ]),
    f("virement", "json", { from: "Training", to: "Utilities", amount: 400000 }),
    f("virementMaxPctOfSource", "number", 10, "policy parameter"),
  ],
  run(i) {
    need(i.monthsElapsed >= 1 && i.monthsElapsed <= 12, "months 1-12");
    const rows = i.lines.map((l) => {
        need(l.budget >= 0, `${l.vote}: budget>=0`);
        const spent = l.actual + l.committed,
          linear = (l.budget * i.monthsElapsed) / 12,
          proj = (l.actual / i.monthsElapsed) * 12 + l.committed;
        return {
          vote: l.vote,
          budget: l.budget,
          actual: l.actual,
          committed: l.committed,
          available: l.budget - spent,
          absorptionPct: round((l.actual / l.budget) * 100, 1),
          expectedAbsorptionPct: round((i.monthsElapsed / 12) * 100, 1),
          varianceToLinear: round(l.actual - linear, 0),
          status:
            spent > l.budget
              ? "OVER-COMMITTED"
              : l.actual > linear * 1.1
                ? "OVERSPENDING pace"
                : l.actual < linear * 0.6
                  ? "UNDERSPENDING (risk of lapsing funds)"
                  : "on track",
          projectedYearEnd: round(proj, 0),
          projectedVariance: round(proj - l.budget, 0),
        };
      }),
      v = i.virement,
      src = i.lines.find((l) => l.vote === v.from),
      dst = i.lines.find((l) => l.vote === v.to);
    need(src && dst && v.amount > 0, "virement votes must exist and amount > 0");
    const avail = src.budget - src.actual - src.committed,
      cap = (src.budget * i.virementMaxPctOfSource) / 100,
      ok = v.amount <= cap && v.amount <= avail;
    return {
      lines: rows,
      totals: {
        budget: sum(i.lines.map((l) => l.budget)),
        actual: sum(i.lines.map((l) => l.actual)),
        committed: sum(i.lines.map((l) => l.committed)),
        absorptionPct: round(
          (sum(i.lines.map((l) => l.actual)) / sum(i.lines.map((l) => l.budget))) * 100,
          1,
        ),
      },
      virement: {
        ...v,
        sourceAvailable: avail,
        policyCap: cap,
        approvable: ok,
        reason: ok
          ? "within policy cap and source has uncommitted funds"
          : [
              v.amount > cap ? `exceeds ${i.virementMaxPctOfSource}% policy cap (${cap})` : null,
              v.amount > avail ? `source only has ${avail} uncommitted` : null,
            ]
              .filter(Boolean)
              .join("; "),
        effect: ok ? `${v.to} budget becomes ${dst.budget + v.amount}` : "no change",
      },
      note: "Virement limits come from the institution's financial regulations: set the parameter accordingly.",
    };
  },
});
