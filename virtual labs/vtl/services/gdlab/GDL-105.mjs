import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "GDL-105",
  lab: "GDLAB",
  title: "Print imposition & job-costing: sheets, up-count, waste and unit price",
  summary:
    "Works out how many finished pieces fit on a press sheet (both orientations, with gripper and gutter), the sheets needed including make-ready waste, and the cost per piece and quote with paper, plates, ink and margin.",
  fields: [
    f("pieceW", "number", 90),
    f("pieceH", "number", 55),
    f("bleed", "number", 3),
    f("sheetW", "number", 450),
    f("sheetH", "number", 320),
    f("gripper", "number", 10),
    f("quantity", "number", 5000),
    f("wastePct", "number", 5),
    f("makeReadySheets", "number", 50),
    f("paperCostPerSheet", "number", 6.5),
    f("plateCost", "number", 1800),
    f("plates", "number", 4),
    f("inkCostPer1000", "number", 400),
    f("runCostPer1000Sheets", "number", 900),
    f("marginPct", "number", 25),
  ],
  run(i) {
    need(i.pieceW > 0 && i.pieceH > 0 && i.quantity > 0, "piece and quantity > 0");
    const w = i.pieceW + 2 * i.bleed,
      h = i.pieceH + 2 * i.bleed,
      uw = i.sheetW,
      uh = i.sheetH - i.gripper,
      fit = (a, b) => Math.floor(uw / a) * Math.floor(uh / b),
      n1 = fit(w, h),
      n2 = fit(h, w),
      up = Math.max(n1, n2),
      orient = n1 >= n2 ? "upright" : "rotated 90°";
    need(up >= 1, "piece does not fit on the sheet");
    const sheets = Math.ceil(i.quantity / up),
      waste = Math.ceil(sheets * (i.wastePct / 100)) + i.makeReadySheets,
      total = sheets + waste,
      paper = total * i.paperCostPerSheet,
      plates = i.plates * i.plateCost,
      ink = (total / 1000) * i.inkCostPer1000,
      run = (total / 1000) * i.runCostPer1000Sheets,
      cost = paper + plates + ink + run,
      price = cost / (1 - i.marginPct / 100),
      usedArea = (up * w * h) / (uw * uh);
    return {
      upPerSheet: up,
      orientation: orient,
      sheetUtilisationPct: round(usedArea * 100, 1),
      sheetsForQuantity: sheets,
      wasteSheets: waste,
      totalSheets: total,
      costs: {
        paper: round(paper, 0),
        plates: round(plates, 0),
        ink: round(ink, 0),
        pressRun: round(run, 0),
        total: round(cost, 0),
      },
      quote: round(price, 0),
      pricePerPiece: round(price / i.quantity, 3),
      costPerPiece: round(cost / i.quantity, 3),
      tip:
        up * 1 < 8
          ? "Try a different sheet size or piece size to raise up-count: fixed costs are spread over more pieces."
          : "Good up-count.",
    };
  },
});
