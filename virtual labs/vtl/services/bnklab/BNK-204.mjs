import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
export default svc({
  id: "BNK-204",
  lab: "BNKLAB",
  title: "Yield-curve bootstrapping: par yields to discount factors, zero rates & forward rates",
  summary:
    "Bootstraps the zero-coupon curve from annual-pay par bond yields one maturity at a time, derives discount factors and one-year forward rates, prices a bond off the curve to prove that the par bonds reprice at 100 and flags an inverted curve.",
  fields: [
    f("parYieldsPct", "json", [10.5, 11, 11.4, 11.6, 11.7]),
    f("bondCoupons", "json", [12, 12, 12, 12, 12]),
    f("bondYears", "number", 5),
  ],
  run(i) {
    const y = i.parYieldsPct.map((x) => x / 100),
      n = y.length;
    need(
      n >= 2 && n <= 30 && y.every((x) => x > -0.05 && x < 1),
      "par yields for maturities 1..n (2-30)",
    );
    const df = [];
    for (let t = 0; t < n; t++) {
      const s = df.reduce((a, b) => a + b, 0);
      df.push((1 - y[t] * s) / (1 + y[t]));
      need(df[t] > 0, `maturity ${t + 1}: non-positive discount factor (yield data inconsistent)`);
    }
    const zero = df.map((d, t) => d ** (-1 / (t + 1)) - 1),
      fwd = df.map((d, t) => (t ? df[t - 1] / d - 1 : 1 / d - 1)),
      rows = df.map((d, t) => ({
        year: t + 1,
        parYieldPct: round(y[t] * 100, 3),
        discountFactor: round(d, 6),
        zeroRatePct: round(zero[t] * 100, 4),
        forwardRatePct: round(fwd[t] * 100, 4),
      })),
      reprice = y.map((c, t) => df.slice(0, t + 1).reduce((a, d) => a + c * d, 0) + df[t]);
    need(
      i.bondYears >= 1 && i.bondYears <= n && i.bondCoupons.length >= i.bondYears,
      `bondYears 1..${n} and a coupon per year`,
    );
    const price =
        df
          .slice(0, i.bondYears)
          .reduce((a, d, k) => a + (i.bondCoupons[k] ?? i.bondCoupons.at(-1)) * d, 0) +
        100 * df[i.bondYears - 1],
      inverted = zero.some((z, t) => t && z < zero[t - 1]);
    return {
      curve: rows,
      parBondsRepriceAt: reprice.map((p) => round(p * 100, 6)),
      couponBondPrice: {
        years: i.bondYears,
        price: round(price, 4),
        note: "sum of coupons and principal discounted at each maturity's own zero rate",
      },
      shape: inverted
        ? "inverted or humped: short rates exceed long rates somewhere (often read as a slowdown signal)"
        : "normal upward-sloping",
      forwardsExplain:
        "The forward rate for year t is the break-even one-year rate that makes rolling over short bonds equal to holding the long bond: DF(t-1)/DF(t) - 1.",
      svg: lineChart({
        title: "Zero and forward rates (%)",
        xs: rows.map((r) => `${r.year}y`),
        series: [
          { name: "zero", values: rows.map((r) => r.zeroRatePct) },
          { name: "forward", values: rows.map((r) => r.forwardRatePct) },
        ],
      }),
    };
  },
});
