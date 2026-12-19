import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { ninv, chi2sf } from "../../core/stats.mjs";
export default svc({
  id: "BNK-202",
  lab: "BNKLAB",
  title: "Value at Risk: historical, parametric & expected shortfall with Kupiec backtest",
  summary:
    "Estimates one-day VaR and expected shortfall of a position from the first window of daily returns by the historical and the normal (variance-covariance) method, then backtests on the later days by counting breaches and applying the Kupiec proportion-of-failures likelihood-ratio test to see whether the model is acceptable.",
  fields: [
    f("position", "number", 10000000),
    f("confidencePct", "number", 99),
    f("estimationDays", "number", 250),
    f("returns", "json", []),
    f("seed", "text", "var-1"),
  ],
  run(i) {
    let R = i.returns;
    if (!Array.isArray(R) || !R.length) {
      const r = rng(i.seed);
      R = Array.from({ length: 500 }, (_, t) => {
        const vol = t > 400 && t < 430 ? 0.025 : 0.01,
          shock = r() < 0.03 ? 3 : 1;
        return vol * shock * r.norm() + 0.0003;
      });
    }
    need(
      R.every(Number.isFinite) &&
        i.estimationDays >= 60 &&
        R.length > i.estimationDays + 20 &&
        i.confidencePct > 90 &&
        i.confidencePct < 100 &&
        i.position > 0,
      "returns > estimationDays + 20, confidence 90-100",
    );
    const a = 1 - i.confidencePct / 100,
      est = R.slice(0, i.estimationDays),
      test = R.slice(i.estimationDays),
      sorted = [...est].sort((x, y) => x - y),
      idx = Math.ceil(a * est.length) - 1,
      hist = -sorted[Math.max(0, idx)],
      tail = sorted.slice(0, Math.max(1, idx + 1)),
      es = -tail.reduce((s, x) => s + x, 0) / tail.length,
      mu = est.reduce((s, x) => s + x, 0) / est.length,
      sd = Math.sqrt(est.reduce((s, x) => s + (x - mu) ** 2, 0) / (est.length - 1)),
      z = -ninv(a),
      par = z * sd - mu;
    const br = (v) => test.filter((x) => -x > v).length,
      N = test.length,
      kup = (x) => {
        const p = a,
          ph = x / N,
          ll = (q) =>
            x === 0
              ? N * Math.log(1 - q)
              : x === N
                ? N * Math.log(q)
                : (N - x) * Math.log(1 - q) + x * Math.log(q);
        return -2 * (ll(p) - ll(ph || 1e-12));
      };
    const row = (nm, v) => {
      const x = br(v),
        lr = Math.max(0, kup(x));
      return {
        method: nm,
        varPct: round(v * 100, 3),
        varAmount: round(v * i.position, 0),
        breaches: x,
        expectedBreaches: round(a * N, 2),
        kupiecLR: round(lr, 3),
        pValue: +chi2sf(lr, 1).toPrecision(3),
        verdict:
          chi2sf(lr, 1) < 0.05
            ? "REJECT: breach rate inconsistent with the confidence level"
            : "accept",
      };
    };
    return {
      estimationDays: est.length,
      backtestDays: N,
      confidencePct: i.confidencePct,
      historical: row("historical simulation", hist),
      parametricNormal: row("variance-covariance (normal)", par),
      expectedShortfall: {
        esPct: round(es * 100, 3),
        esAmount: round(es * i.position, 0),
        note: "average loss on the days worse than VaR: what happens beyond the cut-off",
      },
      dailyVolPct: round(sd * 100, 3),
      excessKurtosisEstimationWindow: round(
        est.reduce((s, x) => s + ((x - mu) / sd) ** 4, 0) / est.length - 3,
        2,
      ),
      reading:
        "Fat tails and volatility clusters make the normal model under-estimate extreme-day losses; breaches cluster in turbulent periods. Basel-style traffic lights count breaches over 250 days.",
    };
  },
});
