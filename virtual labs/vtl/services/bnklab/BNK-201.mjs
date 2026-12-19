import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { ncdf } from "../../core/stats.mjs";
const npdf = (x) => Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI);
export const bs = (S, K, r, q, v, T) => {
  const d1 = (Math.log(S / K) + (r - q + (v * v) / 2) * T) / (v * Math.sqrt(T)),
    d2 = d1 - v * Math.sqrt(T),
    c = S * Math.exp(-q * T) * ncdf(d1) - K * Math.exp(-r * T) * ncdf(d2),
    p = c - S * Math.exp(-q * T) + K * Math.exp(-r * T);
  return { d1, d2, c, p };
};
export default svc({
  id: "BNK-201",
  lab: "BNKLAB",
  title:
    "Black-Scholes option pricing: call/put value, Greeks, put-call parity & implied volatility",
  summary:
    "Prices European calls and puts with a continuous dividend yield, computes delta, gamma, vega, theta and rho, verifies put-call parity to rounding, solves the implied volatility from an observed market price by bisection and shows a spot-price ladder of option values.",
  fields: [
    f("spot", "number", 100),
    f("strike", "number", 100),
    f("ratePct", "number", 5),
    f("dividendPct", "number", 0),
    f("volPct", "number", 20),
    f("years", "number", 1),
    f("marketCallPrice", "number", 12),
  ],
  run(i) {
    need(
      i.spot > 0 && i.strike > 0 && i.volPct > 0 && i.years > 0,
      "spot, strike, vol, years must be positive",
    );
    const r = i.ratePct / 100,
      q = i.dividendPct / 100,
      v = i.volPct / 100,
      T = i.years,
      { d1, d2, c, p } = bs(i.spot, i.strike, r, q, v, T),
      sq = Math.sqrt(T);
    const lo0 = Math.max(0, i.spot * Math.exp(-q * T) - i.strike * Math.exp(-r * T));
    let iv = null;
    if (i.marketCallPrice > lo0 && i.marketCallPrice < i.spot * Math.exp(-q * T)) {
      let lo = 1e-4,
        hi = 5;
      for (let k = 0; k < 100; k++) {
        const m = (lo + hi) / 2;
        bs(i.spot, i.strike, r, q, m, T).c < i.marketCallPrice ? (lo = m) : (hi = m);
      }
      iv = (lo + hi) / 2;
    }
    const ladder = [0.8, 0.9, 1, 1.1, 1.2].map((m) => {
      const x = bs(i.spot * m, i.strike, r, q, v, T);
      return { spot: round(i.spot * m, 2), call: round(x.c, 4), put: round(x.p, 4) };
    });
    return {
      d1: round(d1, 5),
      d2: round(d2, 5),
      call: round(c, 4),
      put: round(p, 4),
      intrinsicCall: round(Math.max(0, i.spot - i.strike), 4),
      timeValueCall: round(c - Math.max(0, i.spot - i.strike), 4),
      greeks: {
        deltaCall: round(Math.exp(-q * T) * ncdf(d1), 4),
        deltaPut: round(Math.exp(-q * T) * (ncdf(d1) - 1), 4),
        gamma: round((Math.exp(-q * T) * npdf(d1)) / (i.spot * v * sq), 6),
        vegaPer1PctVol: round((i.spot * Math.exp(-q * T) * npdf(d1) * sq) / 100, 4),
        thetaCallPerDay: round(
          (-(i.spot * Math.exp(-q * T) * npdf(d1) * v) / (2 * sq) -
            r * i.strike * Math.exp(-r * T) * ncdf(d2) +
            q * i.spot * Math.exp(-q * T) * ncdf(d1)) /
            365,
          4,
        ),
        rhoCallPer1Pct: round((i.strike * T * Math.exp(-r * T) * ncdf(d2)) / 100, 4),
      },
      putCallParityGap: +(
        c -
        p -
        (i.spot * Math.exp(-q * T) - i.strike * Math.exp(-r * T))
      ).toExponential(2),
      impliedVolPctFromMarketCall:
        iv === null
          ? "market price outside no-arbitrage bounds: no implied volatility"
          : round(iv * 100, 3),
      ladder,
      assumptions:
        "European exercise, lognormal prices, constant volatility and rate. Real markets show a volatility smile; the model price is a benchmark, not a quote. Educational: not trading advice.",
    };
  },
});
