import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
import { mean, sd } from "../../core/stats.mjs";
import { barChart } from "../../core/svg.mjs";
const POP = {
  uniform: (r) => r(),
  exponential: (r) => -Math.log(1 - r()),
  "right-skewed (lognormal)": (r) => Math.exp(r.norm() * 0.9),
  bimodal: (r) => (r() < 0.5 ? r.norm() * 0.5 : 4 + r.norm() * 0.5),
  "heavy-tailed (Cauchy-like, clipped)": (r) =>
    Math.max(-50, Math.min(50, Math.tan(Math.PI * (r() - 0.5)))),
};
const skew = (a) => {
  const m = mean(a),
    s = sd(a, false);
  return a.reduce((t, x) => t + ((x - m) / s) ** 3, 0) / a.length;
};
export default svc({
  id: "STL-109",
  lab: "STATLAB",
  title: "Central Limit Theorem laboratory: sampling distributions by simulation",
  summary:
    "Draws thousands of repeated samples from a chosen population shape and sample sizes, and reports how the sampling distribution of the mean approaches normality (skewness), whether its spread equals sigma/sqrt(n), and where the theorem fails (heavy tails).",
  fields: [
    f("population", "text", "right-skewed (lognormal)", "", Object.keys(POP)),
    f("sampleSizes", "json", [2, 5, 15, 40, 100]),
    f("repetitions", "number", 2000),
    f("seed", "text", "clt-1"),
  ],
  run(i) {
    const P = POP[i.population];
    need(P, "unknown population");
    need(
      Array.isArray(i.sampleSizes) &&
        i.sampleSizes.every((n) => n >= 1 && n <= 1000) &&
        i.repetitions >= 200 &&
        i.repetitions <= 20000,
      "sampleSizes 1-1000, repetitions 200-20000",
    );
    const r = rng(i.seed),
      ref = Array.from({ length: 50000 }, () => P(r)),
      mu = mean(ref),
      sg = sd(ref, false),
      rows = i.sampleSizes.map((n) => {
        const m = Array.from({ length: i.repetitions }, () => {
            let s = 0;
            for (let k = 0; k < n; k++) s += P(r);
            return s / n;
          }),
          se = sd(m);
        return {
          n,
          meanOfMeans: round(mean(m), 4),
          sdOfMeans: round(se, 4),
          theoreticalSE: round(sg / Math.sqrt(n), 4),
          seRatio: round(se / (sg / Math.sqrt(n)), 3),
          skewnessOfMeans: round(skew(m), 3),
          within1SDPct: round(
            (m.filter((v) => Math.abs(v - mean(m)) <= se).length / m.length) * 100,
            1,
          ),
          within2SDPct: round(
            (m.filter((v) => Math.abs(v - mean(m)) <= 2 * se).length / m.length) * 100,
            1,
          ),
        };
      }),
      last = rows.at(-1);
    return {
      populationMeanEstimate: round(mu, 3),
      populationSd: round(sg, 3),
      populationSkewness: round(skew(ref), 3),
      results: rows,
      normalReference: { within1SDPct: 68.3, within2SDPct: 95.4 },
      converged: Math.abs(last.skewnessOfMeans) < 0.2 && Math.abs(last.within2SDPct - 95.4) < 2,
      interpretation:
        Math.abs(last.skewnessOfMeans) < 0.2
          ? `By n=${last.n} the means are close to normal even though the population is ${i.population}.`
          : `Still visibly non-normal at n=${last.n}: the more skewed or heavy-tailed the population, the larger n must be (heavy tails may never converge in practice).`,
      svg: barChart({
        title: "Skewness of sample means by n (0 = symmetric)",
        labels: rows.map((x) => `n=${x.n}`),
        series: [{ name: "skew", values: rows.map((x) => Math.abs(x.skewnessOfMeans)) }],
      }),
    };
  },
});
