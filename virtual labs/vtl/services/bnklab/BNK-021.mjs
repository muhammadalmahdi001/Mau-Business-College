import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-021",
  lab: "BNKLAB",
  title: "Foreign exchange: cross rates, spreads & arbitrage check",
  summary:
    "Derives cross rates through a base currency, applies bank buy/sell spread, converts customer amounts both directions and tests a triangle for arbitrage (training rates only).",
  fields: [
    f(
      "rates",
      "json",
      { KES: 129.2, EUR: 0.92, GBP: 0.79, UGX: 3720 },
      "units per 1 USD (TRAINING RATES)",
    ),
    f("spreadPct", "number", 1.5),
    f("from", "text", "EUR"),
    f("to", "text", "KES"),
    f("amount", "number", 1000),
    f("quotedCross", "number", 140.9, "market quote for from/to (arbitrage test)"),
  ],
  run(i) {
    const R = { USD: 1, ...i.rates };
    need(R[i.from] && R[i.to], "unknown currency");
    need(i.amount > 0 && i.spreadPct >= 0, "amount>0, spread>=0");
    const mid = R[i.to] / R[i.from],
      half = i.spreadPct / 200,
      bankBuy = mid * (1 - half),
      bankSell = mid * (1 + half),
      customerGets = i.amount * bankBuy;
    const arb = i.quotedCross ? ((i.quotedCross - mid) / mid) * 100 : 0;
    return {
      midCrossRate: round(mid, 6),
      bankBuysFromCustomerAt: round(bankBuy, 6),
      bankSellsToCustomerAt: round(bankSell, 6),
      customerSellsAmount: {
        give: `${i.amount} ${i.from}`,
        receive: `${round(customerGets, 2)} ${i.to}`,
        spreadCost: round(i.amount * mid - customerGets, 2),
      },
      customerBuysAmount: {
        receive: `${i.amount} ${i.to}`,
        pay: `${round(i.amount / bankSell, 2)} ${i.from}`,
      },
      roundTripLossPct: round((1 - bankBuy / bankSell) * 100, 3),
      triangleArbitrage: {
        quotedCross: i.quotedCross,
        impliedByUSD: round(mid, 4),
        differencePct: round(arb, 3),
        opportunity:
          Math.abs(arb) > i.spreadPct
            ? "Yes, larger than the spread (training scenario)"
            : "No: difference is inside transaction costs",
      },
      banner: "TRAINING RATES - not live market data",
    };
  },
});
