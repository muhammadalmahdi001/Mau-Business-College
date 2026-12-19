import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { lineChart } from "../../core/svg.mjs";
export default svc({
  id: "PAD-203",
  lab: "PADLAB",
  title:
    "Inequality & poverty measures: Gini, Lorenz curve, Theil, Atkinson and FGT poverty indices",
  summary:
    "From an income or consumption distribution computes the Gini coefficient and Lorenz points, quintile shares, the Palma ratio, Theil T and the Atkinson index, then the Foster-Greer-Thorbecke poverty headcount, poverty gap and severity at a poverty line, and the effect of a flat transfer to the poorest.",
  fields: [
    f(
      "incomes",
      "json",
      [1200, 1500, 1800, 2000, 2500, 3000, 3500, 4500, 6000, 9000, 15000, 30000],
    ),
    f("povertyLine", "number", 2500),
    f("atkinsonEpsilon", "number", 1),
    f("transferPerPoor", "number", 300),
  ],
  run(i) {
    const y = [...i.incomes].sort((a, b) => a - b),
      n = y.length;
    need(
      n >= 5 && y.every((v) => v > 0) && i.povertyLine > 0 && i.atkinsonEpsilon > 0,
      ">= 5 positive incomes",
    );
    const tot = y.reduce((a, b) => a + b, 0),
      mu = tot / n,
      gini = (v) => {
        const s = [...v].sort((a, b) => a - b),
          t = s.reduce((a, b) => a + b, 0);
        return (
          (2 * s.reduce((a, x, k) => a + (k + 1) * x, 0)) / (s.length * t) -
          (s.length + 1) / s.length
        );
      },
      lor = [{ popShare: 0, incomeShare: 0 }];
    let cum = 0;
    y.forEach((v, k) => {
      cum += v;
      lor.push({ popShare: round((k + 1) / n, 3), incomeShare: round(cum / tot, 4) });
    });
    const theil = y.reduce((s, v) => s + (v / mu) * Math.log(v / mu), 0) / n,
      e = i.atkinsonEpsilon,
      atk =
        e === 1
          ? 1 - Math.exp(y.reduce((s, v) => s + Math.log(v), 0) / n) / mu
          : 1 - (y.reduce((s, v) => s + (v / mu) ** (1 - e), 0) / n) ** (1 / (1 - e)),
      top = (p) => y.slice(Math.floor(n * (1 - p))).reduce((a, b) => a + b, 0) / tot,
      bot = (p) => y.slice(0, Math.max(1, Math.floor(n * p))).reduce((a, b) => a + b, 0) / tot,
      fgt = (v, a) =>
        v.reduce(
          (s, x) => s + (x < i.povertyLine ? ((i.povertyLine - x) / i.povertyLine) ** a : 0),
          0,
        ) / v.length;
    const after = y.map((v) => (v < i.povertyLine ? v + i.transferPerPoor : v)),
      poor = y.filter((v) => v < i.povertyLine).length,
      cost = poor * i.transferPerPoor;
    return {
      n,
      mean: round(mu, 1),
      median: round(n % 2 ? y[(n - 1) / 2] : (y[n / 2 - 1] + y[n / 2]) / 2, 1),
      gini: round(gini(y), 4),
      palmRatio: round(top(0.1) / bot(0.4), 2),
      top10SharePct: round(top(0.1) * 100, 1),
      bottom40SharePct: round(bot(0.4) * 100, 1),
      theilT: round(theil, 4),
      atkinson: {
        epsilon: e,
        index: round(atk, 4),
        meaning: `society would accept the same welfare with ${round(atk * 100, 1)}% less total income if it were distributed equally`,
      },
      quintileSharesPct: [0, 1, 2, 3, 4].map((q) =>
        round(
          (y
            .slice(Math.floor((n * q) / 5), Math.floor((n * (q + 1)) / 5))
            .reduce((a, b) => a + b, 0) /
            tot) *
            100,
          1,
        ),
      ),
      poverty: {
        line: i.povertyLine,
        headcountPct: round(fgt(y, 0) * 100, 1),
        povertyGapPct: round(fgt(y, 1) * 100, 2),
        severityPct: round(fgt(y, 2) * 100, 3),
      },
      transferScenario: {
        perPoorPerson: i.transferPerPoor,
        costTotal: cost,
        giniAfter: round(gini(after), 4),
        headcountAfterPct: round((after.filter((v) => v < i.povertyLine).length / n) * 100, 1),
        povertyGapAfterPct: round(
          (after.reduce(
            (s, x) => s + (x < i.povertyLine ? (i.povertyLine - x) / i.povertyLine : 0),
            0,
          ) /
            n) *
            100,
          2,
        ),
      },
      lorenz: lor,
      svg: lineChart({
        title: "Lorenz curve (income share by population share)",
        xs: lor.map((p) => p.popShare),
        series: [
          { name: "Lorenz", values: lor.map((p) => p.incomeShare) },
          { name: "equality", values: lor.map((p) => p.popShare) },
        ],
      }),
      note: "Headcount ignores depth of poverty; the gap and severity measures do not. A transfer just below the line can cut headcount while leaving the poorest unchanged.",
    };
  },
});
