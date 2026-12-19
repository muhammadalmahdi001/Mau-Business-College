import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const price = (zero, N, c, T) => {
  const df = Array.from({ length: T }, (_, t) => (1 + zero[t]) ** -(t + 1)),
    ann = df.reduce((a, b) => a + b, 0),
    fix = N * c * ann,
    flt = N * (1 - df[T - 1]);
  return { df, ann, fix, flt, par: (1 - df[T - 1]) / ann, v: flt - fix };
};
export default svc({
  id: "BNK-207",
  lab: "BNKLAB",
  title: "Interest-rate swap valuation: par swap rate, mark-to-market for payer/receiver & DV01",
  summary:
    "Values a plain-vanilla fixed-for-floating swap from a zero curve: discount factors, the fair (par) swap rate, present value of each leg, mark-to-market for the fixed payer and receiver, the effect of a one-basis-point curve shift (DV01) and a parallel-shock table.",
  fields: [
    f("notional", "number", 100000000),
    f("fixedRatePct", "number", 11),
    f("years", "number", 5),
    f("zeroRatesPct", "json", [10.5, 11.0, 11.4, 11.6, 11.7]),
  ],
  run(i) {
    const z = i.zeroRatesPct.map((x) => x / 100);
    need(
      i.years >= 1 && i.years <= z.length && i.notional > 0,
      `years 1..${z.length}, notional > 0`,
    );
    const b = price(z, i.notional, i.fixedRatePct / 100, i.years),
      up = price(
        z.map((x) => x + 0.0001),
        i.notional,
        i.fixedRatePct / 100,
        i.years,
      ),
      dn = price(
        z.map((x) => x - 0.0001),
        i.notional,
        i.fixedRatePct / 100,
        i.years,
      );
    return {
      parSwapRatePct: round(b.par * 100, 4),
      annuityFactor: round(b.ann, 5),
      fixedLegPv: round(b.fix, 0),
      floatingLegPv: round(b.flt, 0),
      mtmFixedPayer: round(b.v, 0),
      mtmFixedReceiver: round(-b.v, 0),
      verdict:
        b.v > 0
          ? "fixed payer is in the money (contract rate below market)"
          : b.v < 0
            ? "fixed receiver is in the money"
            : "at market",
      dv01FixedPayer: round((up.v - dn.v) / 2, 0),
      shocks: [-200, -100, -50, 50, 100, 200].map((bp) => ({
        shiftBp: bp,
        mtmFixedPayer: round(
          price(
            z.map((x) => x + bp / 1e4),
            i.notional,
            i.fixedRatePct / 100,
            i.years,
          ).v,
          0,
        ),
      })),
      discountFactors: b.df.map((d) => round(d, 6)),
      method:
        "Floating leg is worth notional x (1 - DF_T) at inception of the period because it resets to market; fixed leg is coupon x notional x annuity. Credit and collateral adjustments (CVA, CSA discounting) are ignored.",
    };
  },
});
