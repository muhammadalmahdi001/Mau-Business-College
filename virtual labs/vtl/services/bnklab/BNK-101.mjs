import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { npv, irr } from "../../core/lib/fin.mjs";
const payback = (c) => {
  let cum = 0;
  for (let t = 0; t < c.length; t++) {
    const prev = cum;
    cum += c[t];
    if (cum >= 0 && t > 0) return round(t - 1 + -prev / c[t], 2);
  }
  return null;
};
export default svc({
  id: "BNK-101",
  lab: "BNKLAB",
  title: "Capital budgeting: NPV, IRR, payback, profitability index & project ranking",
  summary:
    "Evaluates investment projects from cash-flow schedules: NPV at the hurdle rate, IRR (with multiple-IRR warning), payback and discounted payback, profitability index, the crossover rate for mutually exclusive projects and a capital-rationing ranking.",
  fields: [
    f("discountRatePct", "number", 12),
    f("budget", "number", 3000000),
    f("projects", "json", [
      { name: "Solar lab", flows: [-2000000, 600000, 700000, 800000, 800000, 700000] },
      { name: "New server room", flows: [-1500000, 200000, 400000, 700000, 1000000, 1100000] },
      { name: "Bus", flows: [-1200000, 400000, 400000, 400000, 400000] },
    ]),
  ],
  run(i) {
    const r = i.discountRatePct / 100;
    need(
      r > -0.5 && Array.isArray(i.projects) && i.projects.length,
      "discount rate and projects required",
    );
    const rows = i.projects.map((p) => {
        need(
          p.flows.length >= 2 && p.flows[0] < 0 && p.flows.every(Number.isFinite),
          `${p.name}: flows need an initial outflow and >= 1 later flow`,
        );
        const v = npv(r, p.flows),
          ir = irr(p.flows),
          changes = p.flows
            .slice(1)
            .filter((x, k) => Math.sign(x) !== Math.sign(p.flows[k])).length,
          disc = p.flows.map((c, t) => c / (1 + r) ** t);
        return {
          project: p.name,
          investment: -p.flows[0],
          npv: round(v, 0),
          irrPct: ir === null ? null : round(ir * 100, 2),
          profitabilityIndex: round(1 + v / -p.flows[0], 3),
          paybackYears: payback(p.flows),
          discountedPaybackYears: payback(disc),
          decision: v > 0 ? "ACCEPT (NPV > 0)" : "REJECT",
          multipleIrrWarning:
            changes > 1
              ? "cash flows change sign more than once: IRR may be unreliable, rely on NPV"
              : null,
        };
      }),
      ranked = [...rows].sort((a, b) => b.profitabilityIndex - a.profitabilityIndex);
    let left = i.budget;
    const chosen = [];
    for (const p of ranked)
      if (p.npv > 0 && p.investment <= left) {
        chosen.push(p.project);
        left -= p.investment;
      }
    const cross = [];
    for (let a = 0; a < i.projects.length; a++)
      for (let b = a + 1; b < i.projects.length; b++) {
        const A = i.projects[a].flows,
          B = i.projects[b].flows,
          n = Math.max(A.length, B.length),
          d = Array.from({ length: n }, (_, t) => (A[t] || 0) - (B[t] || 0)),
          x = irr(d);
        cross.push({
          pair: `${i.projects[a].name} vs ${i.projects[b].name}`,
          crossoverRatePct: x === null ? "none (no crossover)" : round(x * 100, 2),
          note:
            x !== null
              ? `Below ${round(x * 100, 1)}% one project has the higher NPV, above it the other: NPV and IRR can rank them differently`
              : "NPV and IRR agree on ranking",
        });
      }
    return {
      discountRatePct: i.discountRatePct,
      projects: rows,
      capitalRationing: {
        budget: i.budget,
        chosenByProfitabilityIndex: chosen,
        unspent: left,
        totalNpv: round(
          rows.filter((x) => chosen.includes(x.project)).reduce((s, x) => s + x.npv, 0),
          0,
        ),
        caveat:
          "Greedy PI ranking is optimal only when projects are divisible; check combinations for indivisible projects.",
      },
      mutuallyExclusiveCrossover: cross,
      rule: "When NPV and IRR conflict for mutually exclusive projects, choose the higher NPV (it measures value added).",
    };
  },
});
