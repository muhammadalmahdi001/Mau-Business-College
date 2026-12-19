import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "BNK-109",
  lab: "BNKLAB",
  title: "Bank capital adequacy, liquidity coverage & balance-sheet health check",
  summary:
    "Computes risk-weighted assets from exposures, capital adequacy (core and total), leverage, loan-to-deposit, liquidity coverage and gross NPL ratios, and compares each with configurable regulatory minimums, showing headroom or shortfall.",
  fields: [
    f("exposures", "json", [
      { name: "Cash & central bank", amount: 800, weightPct: 0 },
      { name: "Government securities", amount: 2500, weightPct: 0 },
      { name: "Interbank placements", amount: 600, weightPct: 20 },
      { name: "Retail mortgages", amount: 1200, weightPct: 35 },
      { name: "Corporate loans", amount: 4200, weightPct: 100 },
      { name: "Past-due loans (net)", amount: 300, weightPct: 150 },
      { name: "Other assets", amount: 400, weightPct: 100 },
    ]),
    f("operationalRwa", "number", 650),
    f("marketRwa", "number", 120),
    f("coreCapital", "number", 900),
    f("tier2Capital", "number", 250),
    f("deposits", "number", 7300),
    f("grossLoans", "number", 5900),
    f("grossNpl", "number", 520),
    f("hqla", "number", 3000),
    f("netCashOutflows30d", "number", 2100),
    f(
      "minimums",
      "json",
      {
        coreCarPct: 10.5,
        totalCarPct: 14.5,
        lcrPct: 100,
        leveragePct: 3,
        loanToDepositMaxPct: 80,
        nplMaxPct: 10,
      },
      "ILLUSTRATIVE: set to the regulator's current prudential minimums",
    ),
  ],
  run(i) {
    need(
      i.exposures.every((e) => e.amount >= 0 && e.weightPct >= 0),
      "exposures need amount>=0 and weightPct>=0",
    );
    const credit = sum(i.exposures.map((e) => (e.amount * e.weightPct) / 100)),
      rwa = credit + i.operationalRwa + i.marketRwa,
      assets = sum(i.exposures.map((e) => e.amount)),
      cap = i.coreCapital + i.tier2Capital,
      m = i.minimums,
      chk = (label, value, min, higherBetter = true) => ({
        ratio: label,
        valuePct: round(value, 2),
        minimumPct: min,
        headroomPct: round(higherBetter ? value - min : min - value, 2),
        status: (higherBetter ? value >= min : value <= min) ? "PASS" : "BREACH",
      }),
      ratios = [
        chk("Core capital / RWA", (i.coreCapital / rwa) * 100, m.coreCarPct),
        chk("Total capital / RWA", (cap / rwa) * 100, m.totalCarPct),
        chk("Leverage (core / total assets)", (i.coreCapital / assets) * 100, m.leveragePct),
        chk(
          "Liquidity coverage (HQLA / 30d net outflows)",
          (i.hqla / i.netCashOutflows30d) * 100,
          m.lcrPct,
        ),
        chk("Loan-to-deposit", (i.grossLoans / i.deposits) * 100, m.loanToDepositMaxPct, false),
        chk("Gross NPL ratio", (i.grossNpl / i.grossLoans) * 100, m.nplMaxPct, false),
      ],
      short = ratios.find((r) => r.ratio === "Total capital / RWA");
    return {
      riskWeightedAssets: {
        credit: round(credit, 1),
        operational: i.operationalRwa,
        market: i.marketRwa,
        total: round(rwa, 1),
      },
      totalAssets: assets,
      ratios,
      breaches: ratios.filter((r) => r.status === "BREACH").map((r) => r.ratio),
      capitalNeededToMeetTotalCar: round(Math.max(0, (m.totalCarPct / 100) * rwa - cap), 1),
      maxRwaGrowthSupportedByCapital: round(cap / (m.totalCarPct / 100) - rwa, 1),
      advice:
        short.status === "BREACH"
          ? "Raise capital, retain earnings, or shrink/de-risk assets: lending growth must stop until the ratio is restored."
          : "Compliant: headroom shows how much risk-weighted growth capital can still support.",
      caution:
        "Thresholds and risk weights are inputs: obtain the regulator's current prudential guidelines for real work.",
    };
  },
});
