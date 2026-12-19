import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "FSS-204",
  lab: "FSSLAB",
  title:
    "Price elasticity & optimal pricing: log-log demand regression and profit-maximising price",
  summary:
    "Estimates constant price elasticity from historical price and quantity observations by log-log regression (with standard error and R-squared), classifies demand as elastic or inelastic and computes the profit-maximising price from the Lerner rule and the revenue-maximising price, warning when the data cannot support extrapolation.",
  fields: [
    f("observations", "json", [
      { price: 10000, quantity: 520 },
      { price: 12000, quantity: 410 },
      { price: 14000, quantity: 330 },
      { price: 16000, quantity: 270 },
      { price: 18000, quantity: 225 },
      { price: 20000, quantity: 185 },
      { price: 22000, quantity: 160 },
    ]),
    f("unitCost", "number", 7000),
    f("currentPrice", "number", 16000),
  ],
  run(i) {
    const O = i.observations;
    need(
      O.length >= 5 &&
        O.every((o) => o.price > 0 && o.quantity > 0) &&
        new Set(O.map((o) => o.price)).size >= 3 &&
        i.unitCost >= 0 &&
        i.currentPrice > 0,
      ">= 5 observations with >= 3 distinct positive prices",
    );
    const x = O.map((o) => Math.log(o.price)),
      y = O.map((o) => Math.log(o.quantity)),
      n = x.length,
      mx = x.reduce((a, b) => a + b) / n,
      my = y.reduce((a, b) => a + b) / n,
      sxx = x.reduce((s, v) => s + (v - mx) ** 2, 0),
      b = x.reduce((s, v, k) => s + (v - mx) * (y[k] - my), 0) / sxx,
      a = my - b * mx,
      sse = y.reduce((s, v, k) => s + (v - a - b * x[k]) ** 2, 0),
      sst = y.reduce((s, v) => s + (v - my) ** 2, 0),
      se = Math.sqrt(sse / (n - 2) / sxx),
      qAt = (p) => Math.exp(a) * p ** b;
    const e = b,
      opt = e < -1 ? (i.unitCost * e) / (1 + e) : null,
      prof = (p) => (p - i.unitCost) * qAt(p),
      lo = Math.min(...O.map((o) => o.price)),
      hi = Math.max(...O.map((o) => o.price)),
      ext = (p) => p < lo || p > hi;
    return {
      elasticity: round(e, 3),
      elasticityStdError: round(se, 3),
      ci95: [round(e - 2.571 * se, 3), round(e + 2.571 * se, 3)],
      rSquared: round(1 - sse / sst, 4),
      demandType:
        Math.abs(e) > 1
          ? "ELASTIC: a price rise lowers revenue"
          : "INELASTIC: a price rise raises revenue",
      demandCurve: `Q = ${round(Math.exp(a), 2)} x P^${round(b, 3)}`,
      atCurrentPrice: {
        price: i.currentPrice,
        predictedQuantity: round(qAt(i.currentPrice), 1),
        revenue: round(i.currentPrice * qAt(i.currentPrice), 0),
        profit: round(prof(i.currentPrice), 0),
      },
      profitMaximisingPrice:
        opt === null
          ? "none: demand is inelastic (|e| <= 1), so raising price always raises profit within the model: the constant-elasticity form is not valid far outside the data"
          : {
              price: round(opt, 0),
              markupPctOverCost: round(((opt - i.unitCost) / i.unitCost) * 100, 1),
              predictedQuantity: round(qAt(opt), 1),
              profit: round(prof(opt), 0),
              profitGainVsCurrentPct: round(
                ((prof(opt) - prof(i.currentPrice)) / Math.abs(prof(i.currentPrice))) * 100,
                1,
              ),
              extrapolationWarning: ext(opt)
                ? `price ${round(opt, 0)} is outside the observed range ${lo}-${hi}: treat as a hypothesis to test, not a forecast`
                : null,
            },
      revenueMaximisingNote:
        e <= -1
          ? "with elasticity below -1 revenue is maximised at the lowest price; profit is maximised above cost by the Lerner rule"
          : "revenue rises with price while |e| < 1",
      caveat:
        "Observational prices are rarely random: seasonality and promotions confound elasticity. Run price experiments before major changes.",
    };
  },
});
