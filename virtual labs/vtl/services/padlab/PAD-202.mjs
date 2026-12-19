import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const npv = (r, cf) => cf.reduce((s, c, t) => s + c / (1 + r) ** t, 0);
const irr = (cf) => {
  let lo = -0.99,
    hi = 10;
  if (npv(lo, cf) * npv(hi, cf) > 0) return null;
  for (let k = 0; k < 200; k++) {
    const m = (lo + hi) / 2;
    npv(lo, cf) * npv(m, cf) <= 0 ? (hi = m) : (lo = m);
  }
  return (lo + hi) / 2;
};
export default svc({
  id: "PAD-202",
  lab: "PADLAB",
  title:
    "Public-project cost-benefit analysis: NPV, benefit-cost ratio, IRR, payback & sensitivity tornado",
  summary:
    "Discounts yearly costs and benefits at the social discount rate to give net present value, benefit-cost ratio, internal rate of return and discounted payback, then flexes each assumption by plus and minus a chosen percentage to rank which uncertainty can flip the decision (tornado), and finds the break-even discount rate.",
  fields: [
    f("years", "number", 10),
    f("discountPct", "number", 8),
    f("capex", "number", 120000000),
    f("annualOpex", "number", 6000000),
    f("annualBenefit", "number", 28000000),
    f("benefitRampYears", "number", 2),
    f("salvagePct", "number", 10),
    f("flexPct", "number", 20),
  ],
  run(i) {
    need(
      Number.isInteger(i.years) &&
        i.years >= 2 &&
        i.years <= 50 &&
        i.discountPct >= 0 &&
        i.capex > 0 &&
        i.annualBenefit >= 0 &&
        i.annualOpex >= 0 &&
        i.flexPct > 0 &&
        i.flexPct < 100 &&
        i.benefitRampYears >= 0 &&
        i.benefitRampYears < i.years,
      "check ranges",
    );
    const flows = (c) =>
        Array.from({ length: c.years + 1 }, (_, t) =>
          t === 0
            ? -c.capex
            : c.annualBenefit *
                (c.benefitRampYears ? Math.min(1, t / (c.benefitRampYears + 1)) : 1) -
              c.annualOpex +
              (t === c.years ? (c.capex * c.salvagePct) / 100 : 0),
        ),
      base = {
        years: i.years,
        capex: i.capex,
        annualOpex: i.annualOpex,
        annualBenefit: i.annualBenefit,
        benefitRampYears: i.benefitRampYears,
        salvagePct: i.salvagePct,
      },
      r0 = i.discountPct / 100,
      cf = flows(base),
      N = (c, r) => npv(r, flows(c)),
      pvB = (c, r) =>
        flows(c).reduce(
          (s, v, t) =>
            s +
            (t
              ? (v + c.annualOpex - (t === c.years ? (c.capex * c.salvagePct) / 100 : 0)) /
                (1 + r) ** t
              : 0),
          0,
        ),
      pvC = (c, r) =>
        c.capex +
        Array.from({ length: c.years }, (_, k) => c.annualOpex / (1 + r) ** (k + 1)).reduce(
          (a, b) => a + b,
          0,
        ) -
        (c.capex * c.salvagePct) / 100 / (1 + r) ** c.years;
    let cum = 0,
      pay = null;
    cf.forEach((v, t) => {
      const prev = cum;
      cum += v / (1 + r0) ** t;
      if (pay === null && cum >= 0 && t) pay = round(t - 1 + -prev / (v / (1 + r0) ** t), 2);
    });
    const base0 = N(base, r0),
      fl = i.flexPct / 100,
      tor = [
        ["capex", "Capital cost"],
        ["annualBenefit", "Annual benefit"],
        ["annualOpex", "Operating cost"],
      ].map(([k, nm]) => {
        const lo = N({ ...base, [k]: base[k] * (1 - fl) }, r0),
          hi = N({ ...base, [k]: base[k] * (1 + fl) }, r0);
        return {
          assumption: nm,
          npvIfLower: round(lo, 0),
          npvIfHigher: round(hi, 0),
          swing: round(Math.abs(hi - lo), 0),
          canFlipDecision: Math.sign(lo) !== Math.sign(hi),
        };
      });
    for (const d of [-2, 2]) {
      const v = N(base, r0 + d / 100);
      tor.push({
        assumption: `Discount rate ${d > 0 ? "+" : ""}${d} pts`,
        npvIfLower: d < 0 ? round(v, 0) : null,
        npvIfHigher: d > 0 ? round(v, 0) : null,
        swing: round(Math.abs(v - base0), 0),
        canFlipDecision: Math.sign(v) !== Math.sign(base0),
      });
    }
    return {
      npv: round(base0, 0),
      benefitCostRatio: round(pvB(base, r0) / pvC(base, r0), 3),
      irrPct: irr(cf) === null ? "no sign change in cash flows" : round(irr(cf) * 100, 2),
      discountedPaybackYears: pay ?? "not within horizon",
      decision:
        base0 > 0 ? "ACCEPT on economic grounds (NPV > 0)" : "REJECT or redesign (NPV <= 0)",
      cashFlows: cf.map((v, t) => ({
        year: t,
        net: round(v, 0),
        presentValue: round(v / (1 + r0) ** t, 0),
      })),
      tornado: tor.sort((a, b) => b.swing - a.swing),
      note: "Benefits must be monetised honestly (avoid double counting); distributional effects, externalities and risk need separate treatment. Use the same discount rate across competing projects.",
    };
  },
});
