import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "FSS-202",
  lab: "FSSLAB",
  title: "Cost-volume-profit: multi-product break-even, margin of safety & operating leverage",
  summary:
    "For a sales mix of products with different prices and variable costs computes the weighted contribution margin, the break-even units and revenue per product, the margin of safety, the degree of operating leverage and the units needed for a target profit, then shows how profit responds to a 10% change in volume.",
  fields: [
    f("fixedCosts", "number", 1200000),
    f("products", "json", [
      { name: "Short course", price: 15000, variableCost: 6000, mixPct: 50, units: 400 },
      { name: "Diploma module", price: 40000, variableCost: 22000, mixPct: 30, units: 240 },
      { name: "Workshop", price: 8000, variableCost: 5000, mixPct: 20, units: 160 },
    ]),
    f("targetProfit", "number", 800000),
  ],
  run(i) {
    const P = i.products;
    need(
      i.fixedCosts >= 0 &&
        P.length >= 1 &&
        P.every((p) => p.price > p.variableCost && p.variableCost >= 0 && p.mixPct > 0) &&
        Math.abs(P.reduce((s, p) => s + p.mixPct, 0) - 100) < 1e-9,
      "each product needs price > variable cost; mix must total 100%",
    );
    const wcm = P.reduce((s, p) => s + ((p.price - p.variableCost) * p.mixPct) / 100, 0),
      wp = P.reduce((s, p) => s + (p.price * p.mixPct) / 100, 0),
      beUnits = i.fixedCosts / wcm,
      tgt = (i.fixedCosts + i.targetProfit) / wcm,
      sales = P.reduce((s, p) => s + p.price * p.units, 0),
      contrib = P.reduce((s, p) => s + (p.price - p.variableCost) * p.units, 0),
      profit = contrib - i.fixedCosts,
      units = P.reduce((s, p) => s + p.units, 0),
      beRev = beUnits * wp,
      mos = sales - beRev,
      prof = (k) => contrib * k - i.fixedCosts;
    return {
      weightedContributionPerUnit: round(wcm, 2),
      weightedPricePerUnit: round(wp, 2),
      breakEvenTotalUnits: Math.ceil(beUnits),
      breakEvenRevenue: round(beRev, 0),
      byProduct: P.map((p) => ({
        product: p.name,
        contributionPerUnit: p.price - p.variableCost,
        cmRatioPct: round(((p.price - p.variableCost) / p.price) * 100, 1),
        breakEvenUnits: Math.ceil((beUnits * p.mixPct) / 100),
        plannedUnits: p.units,
      })),
      currentSales: sales,
      currentContribution: contrib,
      currentProfit: profit,
      marginOfSafetyRevenue: round(mos, 0),
      marginOfSafetyPct: round((mos / sales) * 100, 1),
      degreeOfOperatingLeverage: profit > 0 ? round(contrib / profit, 2) : null,
      unitsForTargetProfit: Math.ceil(tgt),
      volumeSensitivity: [-10, 10].map((d) => ({
        volumeChangePct: d,
        profit: round(prof(1 + d / 100), 0),
        profitChangePct: profit
          ? round(((prof(1 + d / 100) - profit) / Math.abs(profit)) * 100, 1)
          : null,
      })),
      caution:
        units &&
        "The break-even holds only at the assumed sales mix: shifting to low-margin products raises the break-even point even if total units are unchanged.",
    };
  },
});
