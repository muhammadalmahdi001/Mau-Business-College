import { svc, f } from "../../core/define.mjs";
import { need, rng, round } from "../../core/util.mjs";
import { barChart } from "../../core/svg.mjs";
export default svc({
  id: "AIL-110",
  lab: "AILAB",
  title: "Probability calibration: reliability bins, ECE, Brier score & log-loss",
  summary:
    "Checks whether predicted probabilities mean what they say: bins predictions against observed frequencies, computes expected calibration error, Brier score and log-loss, flags over/under-confidence, and applies a simple Platt-style temperature rescale to show calibration can be repaired.",
  fields: [
    f("probabilities", "json", []),
    f("outcomes", "json", []),
    f("bins", "number", 10),
    f("overconfidence", "number", 2.2, "synthetic data: >1 makes the model overconfident"),
    f("seed", "text", "cal-1"),
  ],
  run(i) {
    let p = i.probabilities,
      y = i.outcomes;
    if (!Array.isArray(p) || !p.length) {
      const r = rng(i.seed);
      p = [];
      y = [];
      for (let k = 0; k < 800; k++) {
        const z = r.norm() * 1.5,
          tp = 1 / (1 + Math.exp(-z));
        y.push(r() < tp ? 1 : 0);
        p.push(1 / (1 + Math.exp(-z * i.overconfidence)));
      }
    }
    need(
      p.length === y.length &&
        p.length >= 20 &&
        p.every((v) => v >= 0 && v <= 1) &&
        y.every((v) => v === 0 || v === 1),
      "probabilities in [0,1], outcomes 0/1, equal length >= 20",
    );
    need(i.bins >= 3 && i.bins <= 20, "bins 3-20");
    const stats = (pp) => {
      const B = Array.from({ length: i.bins }, () => ({ n: 0, conf: 0, hit: 0 }));
      pp.forEach((v, k) => {
        const b = B[Math.min(i.bins - 1, Math.floor(v * i.bins))];
        b.n++;
        b.conf += v;
        b.hit += y[k];
      });
      const ece = B.reduce(
          (s, b) => s + (b.n ? (b.n / pp.length) * Math.abs(b.hit / b.n - b.conf / b.n) : 0),
          0,
        ),
        brier = pp.reduce((s, v, k) => s + (v - y[k]) ** 2, 0) / pp.length,
        ll =
          -pp.reduce(
            (s, v, k) =>
              s + (y[k] ? Math.log(Math.max(v, 1e-12)) : Math.log(Math.max(1 - v, 1e-12))),
            0,
          ) / pp.length;
      return { B, ece, brier, ll };
    };
    const logit = (v) => Math.log(Math.max(v, 1e-9) / Math.max(1 - v, 1e-9));
    let bestT = 1,
      bestLL = Infinity;
    for (let T = 0.2; T <= 6; T += 0.02) {
      const q = p.map((v) => 1 / (1 + Math.exp(-logit(v) / T))),
        ll = stats(q).ll;
      if (ll < bestLL) {
        bestLL = ll;
        bestT = T;
      }
    }
    const before = stats(p),
      q = p.map((v) => 1 / (1 + Math.exp(-logit(v) / bestT))),
      after = stats(q),
      avgConf = p.reduce((a, b) => a + b, 0) / p.length,
      rate = y.reduce((a, b) => a + b, 0) / y.length,
      row = (b, k) => ({
        bin: `${round(k / i.bins, 2)}-${round((k + 1) / i.bins, 2)}`,
        n: b.n,
        meanPredicted: b.n ? round(b.conf / b.n, 3) : null,
        observedFrequency: b.n ? round(b.hit / b.n, 3) : null,
        gap: b.n ? round(b.hit / b.n - b.conf / b.n, 3) : null,
      });
    return {
      samples: p.length,
      baseRate: round(rate, 3),
      meanPredicted: round(avgConf, 3),
      before: {
        ece: round(before.ece, 4),
        brier: round(before.brier, 4),
        logLoss: round(before.ll, 4),
      },
      reliabilityTable: before.B.map(row),
      diagnosis:
        before.ece < 0.03
          ? "well calibrated"
          : before.B.filter((b) => b.n > 10 && b.hit / b.n < b.conf / b.n - 0.03).length >
              before.B.filter((b) => b.n > 10 && b.hit / b.n > b.conf / b.n + 0.03).length
            ? "OVERCONFIDENT: high predicted probabilities occur less often than claimed"
            : "UNDERCONFIDENT or mixed",
      recalibration: {
        temperature: round(bestT, 2),
        ece: round(after.ece, 4),
        brier: round(after.brier, 4),
        logLoss: round(after.ll, 4),
        improved: after.ece < before.ece,
      },
      note: "Fit the temperature on a validation set, not on the data used to report final performance. Calibration and discrimination (AUC) are different properties.",
      svg: barChart({
        title: "Observed frequency vs mean prediction per bin",
        labels: before.B.map((_, k) => `${k + 1}`),
        series: [
          { name: "predicted", values: before.B.map((b) => (b.n ? round(b.conf / b.n, 3) : 0)) },
          { name: "observed", values: before.B.map((b) => (b.n ? round(b.hit / b.n, 3) : 0)) },
        ],
      }),
    };
  },
});
