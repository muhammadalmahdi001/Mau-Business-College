import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-031",
  lab: "AILAB",
  title: "Data drift monitoring (PSI & KS)",
  summary:
    "Compares live feature values with the training reference: Population Stability Index (reference-quantile bins), Kolmogorov-Smirnov statistic with p-value, and mean shift in standard deviations.",
  fields: [
    f(
      "reference",
      "json",
      Array.from({ length: 60 }, (_, k) => 40 + ((k * 37) % 41)),
    ),
    f(
      "current",
      "json",
      Array.from({ length: 60 }, (_, k) => 55 + ((k * 29) % 41)),
    ),
    f("bins", "number", 8),
  ],
  run(i) {
    const a = i.reference.map(Number),
      b = i.current.map(Number);
    need(
      a.length >= 20 && b.length >= 20 && [...a, ...b].every(Number.isFinite),
      "need >= 20 numeric values in each sample",
    );
    const edges = Array.from({ length: i.bins - 1 }, (_, k) => quantile(a, (k + 1) / i.bins)),
      bin = (v) => edges.filter((e) => v > e).length,
      cnt = (x) => {
        const c = Array(i.bins).fill(0);
        x.forEach((v) => c[bin(v)]++);
        return c.map((n) => Math.max(n, 0.5) / x.length);
      },
      pa = cnt(a),
      pb = cnt(b),
      psi = sum(pa.map((p, k) => (pb[k] - p) * Math.log(pb[k] / p)));
    const all = [...new Set([...a, ...b])].sort((x, y) => x - y);
    let ks = 0;
    for (const v of all)
      ks = Math.max(
        ks,
        Math.abs(
          a.filter((x) => x <= v).length / a.length - b.filter((x) => x <= v).length / b.length,
        ),
      );
    const en = Math.sqrt((a.length * b.length) / (a.length + b.length)),
      lam = (en + 0.12 + 0.11 / en) * ks;
    let p = 0;
    for (let j = 1; j <= 100; j++) p += 2 * (-1) ** (j - 1) * Math.exp(-2 * j * j * lam * lam);
    p = Math.min(1, Math.max(0, p));
    const shift = (mean(b) - mean(a)) / (sd(a) || 1);
    return {
      psi: round(psi, 4),
      psiVerdict:
        psi < 0.1
          ? "no significant drift"
          : psi < 0.25
            ? "moderate drift: investigate"
            : "significant drift: retrain/review model",
      ks: { statistic: round(ks, 4), pValue: round(p, 5), driftAtAlpha05: p < 0.05 },
      meanShiftInReferenceSd: round(shift, 2),
      referenceMean: round(mean(a), 2),
      currentMean: round(mean(b), 2),
      binTable: pa.map((x, k) => ({
        bin: k + 1,
        reference: round(x, 3),
        current: round(pb[k], 3),
      })),
      action:
        psi >= 0.25
          ? "Trigger retraining review and check upstream data pipeline"
          : "Continue monitoring",
    };
  },
});
