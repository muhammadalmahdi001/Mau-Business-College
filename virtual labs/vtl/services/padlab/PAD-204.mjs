import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
export default svc({
  id: "PAD-204",
  lab: "PADLAB",
  title:
    "Public debt sustainability: debt-to-GDP path, stabilising primary balance & shock scenarios",
  summary:
    "Projects the debt-to-GDP ratio with d(t+1) = d(t)(1+r)/(1+g) - primary balance, computes the primary surplus that would stabilise or reduce debt (the r-g rule), tests growth, interest-rate and exchange-rate shock scenarios against a debt ceiling and reports the year the ceiling would be breached.",
  fields: [
    f("debtPctGdp", "number", 68),
    f("effectiveInterestPct", "number", 9),
    f("realGrowthPct", "number", 5),
    f("inflationPct", "number", 5),
    f("primaryBalancePctGdp", "number", -1),
    f("years", "number", 10),
    f("ceilingPctGdp", "number", 55),
    f("fxShare", "number", 0.5, "share of debt in foreign currency"),
    f("depreciationShockPct", "number", 15),
  ],
  run(i) {
    need(
      i.debtPctGdp > 0 &&
        i.years >= 3 &&
        i.years <= 40 &&
        i.fxShare >= 0 &&
        i.fxShare <= 1 &&
        i.realGrowthPct > -20 &&
        i.effectiveInterestPct >= 0,
      "check ranges",
    );
    const g = (1 + i.realGrowthPct / 100) * (1 + i.inflationPct / 100) - 1,
      r = i.effectiveInterestPct / 100,
      path = (d0, rr, gg, pb, yrs) => {
        const o = [d0];
        for (let t = 0; t < yrs; t++) o.push((o[t] * (1 + rr)) / (1 + gg) - pb);
        return o;
      },
      base = path(i.debtPctGdp, r, g, i.primaryBalancePctGdp, i.years),
      stab = (i.debtPctGdp * (r - g)) / (1 + g),
      br = (p) => {
        const k = p.findIndex((d) => d > i.ceilingPctGdp);
        return k < 0 ? "not within horizon" : `year ${k}`;
      };
    const sc = [
      { name: "Baseline", p: base },
      {
        name: "Growth 2 pts lower",
        p: path(
          i.debtPctGdp,
          r,
          (1 + (i.realGrowthPct - 2) / 100) * (1 + i.inflationPct / 100) - 1,
          i.primaryBalancePctGdp,
          i.years,
        ),
      },
      {
        name: "Interest +3 pts",
        p: path(i.debtPctGdp, r + 0.03, g, i.primaryBalancePctGdp, i.years),
      },
      {
        name: `Currency depreciates ${i.depreciationShockPct}% (one-off)`,
        p: path(
          i.debtPctGdp * (1 + i.fxShare * (i.depreciationShockPct / 100)),
          r,
          g,
          i.primaryBalancePctGdp,
          i.years,
        ),
      },
      {
        name: "Fiscal consolidation: +2 pts primary balance",
        p: path(i.debtPctGdp, r, g, i.primaryBalancePctGdp + 2, i.years),
      },
    ];
    return {
      nominalGrowthPct: round(g * 100, 2),
      interestMinusGrowthPts: round((r - g) * 100, 2),
      regime:
        r > g
          ? "r > g: debt snowballs unless the primary balance is in surplus"
          : "r <= g: debt ratio can fall even with small primary deficits",
      primaryBalanceToStabiliseDebtPctGdp: round(stab, 2),
      currentPrimaryBalancePctGdp: i.primaryBalancePctGdp,
      gapToStabilisation: round(stab - i.primaryBalancePctGdp, 2),
      baselinePath: base.map((d, t) => ({ year: t, debtPctGdp: round(d, 1) })),
      debtAtHorizon: round(base.at(-1), 1),
      scenarios: sc.map((s) => ({
        scenario: s.name,
        debtAtHorizonPctGdp: round(s.p.at(-1), 1),
        ceilingBreach: br(s.p),
      })),
      verdict:
        base.at(-1) > base[0] + 0.05
          ? "UNSUSTAINABLE on current policy: the ratio keeps rising"
          : "stable or falling on current policy",
      svg: lineChart({
        title: "Debt / GDP (%)",
        xs: base.map((_, t) => t),
        series: sc
          .slice(0, 4)
          .map((s) => ({ name: s.name.slice(0, 18), values: s.p.map((d) => round(d, 1)) })),
      }),
      note: "Approximation using the effective nominal interest rate on the stock of debt; real analysis tracks maturity, currency composition, contingent liabilities and the primary balance responding to growth.",
    };
  },
});
