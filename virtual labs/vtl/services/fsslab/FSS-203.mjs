import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { ninv } from "../../core/stats.mjs";
export default svc({
  id: "FSS-203",
  lab: "FSSLAB",
  title: "Inventory control: EOQ, safety stock, reorder point & ABC classification",
  summary:
    "For each stock item computes the economic order quantity, order frequency, total ordering-plus-holding cost, the safety stock for a service level given demand and lead-time variability, the reorder point, and ranks all items by annual usage value into ABC classes to focus control effort.",
  fields: [
    f("items", "json", [
      {
        item: "Printer paper (ream)",
        annualDemand: 12000,
        unitCost: 600,
        orderCost: 2500,
        holdingPct: 20,
        leadTimeDays: 7,
        dailyDemandSd: 12,
        leadTimeSdDays: 2,
      },
      {
        item: "Toner cartridge",
        annualDemand: 600,
        unitCost: 9500,
        orderCost: 2500,
        holdingPct: 20,
        leadTimeDays: 14,
        dailyDemandSd: 0.8,
        leadTimeSdDays: 4,
      },
      {
        item: "Marker pen",
        annualDemand: 5000,
        unitCost: 80,
        orderCost: 2500,
        holdingPct: 20,
        leadTimeDays: 5,
        dailyDemandSd: 6,
        leadTimeSdDays: 1,
      },
      {
        item: "Network cable (box)",
        annualDemand: 90,
        unitCost: 14000,
        orderCost: 3500,
        holdingPct: 20,
        leadTimeDays: 21,
        dailyDemandSd: 0.2,
        leadTimeSdDays: 5,
      },
      {
        item: "Whiteboard cleaner",
        annualDemand: 400,
        unitCost: 350,
        orderCost: 2500,
        holdingPct: 20,
        leadTimeDays: 5,
        dailyDemandSd: 1,
        leadTimeSdDays: 1,
      },
    ]),
    f("serviceLevelPct", "number", 95),
    f("workingDays", "number", 250),
  ],
  run(i) {
    need(
      i.items.length >= 1 &&
        i.serviceLevelPct > 50 &&
        i.serviceLevelPct < 100 &&
        i.workingDays >= 50 &&
        i.workingDays <= 365,
      "check inputs",
    );
    const z = ninv(i.serviceLevelPct / 100),
      R = i.items
        .map((t) => {
          need(
            t.annualDemand > 0 &&
              t.unitCost > 0 &&
              t.orderCost >= 0 &&
              t.holdingPct > 0 &&
              t.leadTimeDays >= 0,
            `${t.item}: positive demand, cost and holding`,
          );
          const H = (t.unitCost * t.holdingPct) / 100,
            q = Math.sqrt((2 * t.annualDemand * t.orderCost) / H),
            d = t.annualDemand / i.workingDays,
            sdL = Math.sqrt(t.leadTimeDays * t.dailyDemandSd ** 2 + d ** 2 * t.leadTimeSdDays ** 2),
            ss = z * sdL;
          return {
            item: t.item,
            annualUsageValue: round(t.annualDemand * t.unitCost, 0),
            eoq: Math.ceil(q),
            ordersPerYear: round(t.annualDemand / q, 1),
            daysBetweenOrders: round(i.workingDays / (t.annualDemand / q), 1),
            annualOrderingCost: round((t.annualDemand / q) * t.orderCost, 0),
            annualHoldingCost: round((q / 2) * H, 0),
            totalVariableCost: round(Math.sqrt(2 * t.annualDemand * t.orderCost * H), 0),
            safetyStock: Math.ceil(ss),
            reorderPoint: Math.ceil(d * t.leadTimeDays + ss),
            avgDailyDemand: round(d, 2),
          };
        })
        .sort((a, b) => b.annualUsageValue - a.annualUsageValue),
      tot = R.reduce((s, r) => s + r.annualUsageValue, 0);
    let cum = 0;
    for (const r of R) {
      cum += r.annualUsageValue;
      r.cumulativeValuePct = round((cum / tot) * 100, 1);
      r.abcClass =
        cum - r.annualUsageValue < 0.8 * tot
          ? "A"
          : cum - r.annualUsageValue < 0.95 * tot
            ? "B"
            : "C";
    }
    return {
      zScore: round(z, 3),
      serviceLevelPct: i.serviceLevelPct,
      items: R,
      abcSummary: ["A", "B", "C"].map((c) => ({
        class: c,
        items: R.filter((r) => r.abcClass === c).length,
        valuePct: round(
          (R.filter((r) => r.abcClass === c).reduce((s, r) => s + r.annualUsageValue, 0) / tot) *
            100,
          1,
        ),
      })),
      formulas:
        "EOQ = sqrt(2DS/H); at EOQ ordering cost equals holding cost; safety stock = z x sqrt(L sd_d^2 + d^2 sd_L^2); ROP = d L + SS",
      note: "A items deserve tight control and frequent review; C items can use two-bin systems.",
    };
  },
});
