import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const price = (c, face, y, n, m) => {
  let p = 0;
  for (let t = 1; t <= n * m; t++) p += (c * face) / m / (1 + y / m) ** t;
  return p + face / (1 + y / m) ** (n * m);
};
export default svc({
  id: "BNK-102",
  lab: "BNKLAB",
  title: "Bond pricing, yield to maturity, duration & convexity",
  summary:
    "Prices a coupon bond from its yield, solves the yield from a market price, computes Macaulay and modified duration and convexity, and compares the duration/convexity estimate of the price change against the exact repricing for a yield shock.",
  fields: [
    f("faceValue", "number", 100),
    f("couponRatePct", "number", 12),
    f("yearsToMaturity", "number", 10),
    f("paymentsPerYear", "number", 2),
    f("yieldPct", "number", 14),
    f("marketPrice", "number", 0, "0 = skip yield solve"),
    f("shockBp", "number", 100),
  ],
  run(i) {
    need(
      i.faceValue > 0 &&
        i.yearsToMaturity > 0 &&
        [1, 2, 4, 12].includes(i.paymentsPerYear) &&
        i.couponRatePct >= 0,
      "face>0, maturity>0, payments 1/2/4/12",
    );
    const m = i.paymentsPerYear,
      c = i.couponRatePct / 100,
      y = i.yieldPct / 100,
      n = i.yearsToMaturity,
      N = Math.round(n * m);
    need(Math.abs(N - n * m) < 1e-9, "maturity must be a whole number of periods");
    const P = price(c, i.faceValue, y, n, m);
    let mac = 0,
      cvx = 0;
    for (let t = 1; t <= N; t++) {
      const cf = (c * i.faceValue) / m + (t === N ? i.faceValue : 0),
        pv = cf / (1 + y / m) ** t;
      mac += (t / m) * pv;
      cvx += (t * (t + 1) * pv) / (1 + y / m) ** 2 / m ** 2;
    }
    mac /= P;
    cvx /= P;
    const mod = mac / (1 + y / m),
      dy = i.shockBp / 1e4,
      approx = P * (-mod * dy + 0.5 * cvx * dy * dy),
      exact = price(c, i.faceValue, y + dy, n, m) - P,
      durOnly = P * -mod * dy,
      out = {
        priceAtYield: round(P, 4),
        tradesAt:
          P > i.faceValue + 1e-9
            ? "premium (coupon > yield)"
            : P < i.faceValue - 1e-9
              ? "discount (coupon < yield)"
              : "par",
        currentYieldPct: round(((c * i.faceValue) / P) * 100, 3),
        macaulayDurationYears: round(mac, 3),
        modifiedDuration: round(mod, 3),
        convexity: round(cvx, 2),
        shock: {
          bp: i.shockBp,
          exactPriceChange: round(exact, 4),
          durationOnlyEstimate: round(durOnly, 4),
          durationPlusConvexityEstimate: round(approx, 4),
          durationErrorPct: round(((durOnly - exact) / exact) * 100, 2),
          withConvexityErrorPct: round(((approx - exact) / exact) * 100, 3),
        },
        rule: "Price and yield move inversely; longer duration = more rate risk; convexity corrects duration's overestimate of losses and underestimate of gains.",
      };
    if (i.marketPrice > 0) {
      let lo = -0.5,
        hi = 2;
      for (let k = 0; k < 200; k++) {
        const mid = (lo + hi) / 2;
        price(c, i.faceValue, mid, n, m) > i.marketPrice ? (lo = mid) : (hi = mid);
      }
      out.yieldToMaturityFromPricePct = round(((lo + hi) / 2) * 100, 4);
    }
    return out;
  },
});
