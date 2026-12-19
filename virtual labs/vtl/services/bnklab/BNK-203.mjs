import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { inv, mv } from "../../core/lib/mat.mjs";
import { lineChart } from "../../core/svg.mjs";
export default svc({
  id: "BNK-203",
  lab: "BNKLAB",
  title:
    "Mean-variance portfolio theory: diversification, minimum-variance & tangency portfolios, efficient frontier",
  summary:
    "Builds the covariance matrix from volatilities and correlations, evaluates a given weight vector (return, risk, Sharpe), solves analytically for the global minimum-variance and the maximum-Sharpe (tangency) portfolios, traces the efficient frontier by the two-fund theorem and shows the diversification benefit against the weighted-average risk.",
  fields: [
    f("assets", "json", ["Equity fund", "Bond fund", "Money market"]),
    f("expReturnPct", "json", [11, 7, 4.5]),
    f("volPct", "json", [20, 8, 1]),
    f("corr", "json", [
      [1, 0.2, 0],
      [0.2, 1, 0.1],
      [0, 0.1, 1],
    ]),
    f("weights", "json", [0.5, 0.3, 0.2]),
    f("riskFreePct", "number", 4),
  ],
  run(i) {
    const n = i.assets.length;
    need(
      n >= 2 &&
        n <= 10 &&
        i.expReturnPct.length === n &&
        i.volPct.length === n &&
        i.corr.length === n &&
        i.corr.every(
          (r, a) =>
            r.length === n &&
            r.every((x, b) => Math.abs(x - i.corr[b][a]) < 1e-9 && Math.abs(x) <= 1) &&
            r[a] === 1,
        ) &&
        i.weights.length === n &&
        Math.abs(i.weights.reduce((a, b) => a + b, 0) - 1) < 1e-9 &&
        i.volPct.every((x) => x > 0),
      "consistent arrays; corr symmetric with 1 on the diagonal; weights sum to 1",
    );
    const mu = i.expReturnPct.map((x) => x / 100),
      sd = i.volPct.map((x) => x / 100),
      S = sd.map((a, r) => sd.map((b, c) => a * b * i.corr[r][c])),
      rf = i.riskFreePct / 100,
      stat = (w) => {
        const m = w.reduce((s, x, k) => s + x * mu[k], 0),
          v = mv(S, w).reduce((s, x, k) => s + x * w[k], 0);
        return { ret: m, vol: Math.sqrt(v), sharpe: (m - rf) / Math.sqrt(v) };
      },
      show = (w) => {
        const s = stat(w);
        return {
          weightsPct: Object.fromEntries(i.assets.map((a, k) => [a, round(w[k] * 100, 2)])),
          expectedReturnPct: round(s.ret * 100, 3),
          riskPct: round(s.vol * 100, 3),
          sharpe: round(s.sharpe, 3),
        };
      };
    const Si = inv(S),
      one = Array(n).fill(1),
      a = mv(Si, one),
      A = a.reduce((x, y) => x + y, 0),
      gmv = a.map((x) => x / A),
      ex = mu.map((x) => x - rf),
      t = mv(Si, ex),
      Tt = t.reduce((x, y) => x + y, 0),
      tan = t.map((x) => x / Tt),
      B = mv(Si, mu),
      g1 = B.map((x, k) => x),
      s1 = g1.reduce((x, y) => x + y, 0),
      w2 = g1.map((x) => x / s1),
      mg = stat(gmv).ret,
      m2 = stat(w2).ret,
      targets = Array.from({ length: 11 }, (_, k) => mg + ((Math.max(...mu) * 1.15 - mg) * k) / 10),
      front = targets.map((m) => {
        const lam = Math.abs(m2 - mg) < 1e-12 ? 0 : (m - mg) / (m2 - mg),
          w = gmv.map((x, k) => x + lam * (w2[k] - x));
        const s = stat(w);
        return { targetReturnPct: round(m * 100, 2), riskPct: round(s.vol * 100, 3) };
      });
    const s0 = stat(i.weights),
      avgRisk = i.weights.reduce((s, x, k) => s + x * sd[k], 0);
    return {
      yourPortfolio: show(i.weights),
      diversification: {
        weightedAverageOfVolatilitiesPct: round(avgRisk * 100, 3),
        portfolioRiskPct: round(s0.vol * 100, 3),
        riskRemovedByDiversificationPct: round((1 - s0.vol / avgRisk) * 100, 1),
      },
      globalMinimumVariance: show(gmv),
      tangency: show(tan),
      efficientFrontier: front,
      hasNegativeWeights: [...gmv, ...tan].some((x) => x < -1e-9),
      caution:
        "Analytic solutions allow short positions (negative weights); constrained long-only optimisation needs a numerical solver. Inputs are estimates: results are very sensitive to expected returns.",
      svg: lineChart({
        title: "Efficient frontier: risk % by target return %",
        xs: front.map((x) => x.targetReturnPct),
        series: [{ name: "risk %", values: front.map((x) => x.riskPct) }],
      }),
    };
  },
});
