import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean } from "../../core/util.mjs";
export default svc({
  id: "BNK-023",
  lab: "BNKLAB",
  title: "Financial statement ratio analysis",
  summary:
    "Computes liquidity, leverage, profitability and efficiency ratios from statement figures and classifies each against reference bands with a written assessment.",
  fields: [
    f("bs", "json", {
      currentAssets: 480000,
      inventory: 150000,
      cash: 90000,
      totalAssets: 1200000,
      currentLiabilities: 300000,
      totalLiabilities: 700000,
      equity: 500000,
    }),
    f("is", "json", {
      revenue: 1500000,
      cogs: 900000,
      operatingProfit: 220000,
      interest: 40000,
      netProfit: 130000,
    }),
  ],
  run(i) {
    const b = i.bs,
      s = i.is;
    need(
      b.currentLiabilities > 0 && b.totalAssets > 0 && b.equity > 0 && s.revenue > 0,
      "liabilities, assets, equity, revenue must be positive",
    );
    need(
      Math.abs(b.totalAssets - (b.totalLiabilities + b.equity)) < 1,
      `Balance sheet does not balance: assets ${b.totalAssets} vs L+E ${b.totalLiabilities + b.equity}`,
    );
    const band = (v, lo, hi, hiBetter = true) =>
      hiBetter
        ? v >= hi
          ? "strong"
          : v >= lo
            ? "acceptable"
            : "weak"
        : v <= lo
          ? "strong"
          : v <= hi
            ? "acceptable"
            : "weak";
    const R = [
      [
        "Current ratio",
        b.currentAssets / b.currentLiabilities,
        band(b.currentAssets / b.currentLiabilities, 1, 1.5),
      ],
      [
        "Quick ratio",
        (b.currentAssets - b.inventory) / b.currentLiabilities,
        band((b.currentAssets - b.inventory) / b.currentLiabilities, 0.8, 1),
      ],
      ["Cash ratio", b.cash / b.currentLiabilities, band(b.cash / b.currentLiabilities, 0.2, 0.5)],
      [
        "Debt-to-equity",
        b.totalLiabilities / b.equity,
        band(b.totalLiabilities / b.equity, 1, 2, false),
      ],
      [
        "Gross margin %",
        ((s.revenue - s.cogs) / s.revenue) * 100,
        band(((s.revenue - s.cogs) / s.revenue) * 100, 20, 35),
      ],
      [
        "Net margin %",
        (s.netProfit / s.revenue) * 100,
        band((s.netProfit / s.revenue) * 100, 5, 10),
      ],
      [
        "Return on equity %",
        (s.netProfit / b.equity) * 100,
        band((s.netProfit / b.equity) * 100, 8, 15),
      ],
      [
        "Return on assets %",
        (s.netProfit / b.totalAssets) * 100,
        band((s.netProfit / b.totalAssets) * 100, 3, 8),
      ],
      [
        "Interest cover (x)",
        s.interest ? s.operatingProfit / s.interest : null,
        s.interest ? band(s.operatingProfit / s.interest, 2, 4) : "n/a",
      ],
      ["Asset turnover (x)", s.revenue / b.totalAssets, band(s.revenue / b.totalAssets, 0.5, 1)],
    ].map(([name, v, rating]) => ({ ratio: name, value: v === null ? null : round(v, 2), rating }));
    return {
      ratios: R,
      weak: R.filter((r) => r.rating === "weak").map((r) => r.ratio),
      assessment:
        R.filter((r) => r.rating === "weak").length >= 3
          ? "Several weak indicators: elevated credit risk."
          : R.some((r) => r.rating === "weak")
            ? "Mixed picture: examine the weak ratios."
            : "Sound on these measures.",
      caution: "Reference bands are generic; compare with industry peers and trend.",
    };
  },
});
