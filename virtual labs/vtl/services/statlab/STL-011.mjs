import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
import * as S from "../../core/stats.mjs";
const {
  mean,
  sd,
  variance,
  median,
  quantile,
  nums,
  tcdf,
  tinv,
  ncdf,
  ninv,
  lgamma,
  chi2sf,
  ibeta,
  ols,
  pearson,
  rank,
} = S;
const lf = (n) => lgamma(n + 1);
export default svc({
  id: "STL-011",
  lab: "STATLAB",
  title: "Probability distributions",
  summary:
    "Binomial, Poisson and Normal: point probability, cumulative, interval probability and quantile, with mean/variance and the conditions that justify the model.",
  fields: [
    f("dist", "text", "binomial", "binomial | poisson | normal"),
    f("n", "number", 10),
    f("p", "number", 0.3),
    f("lambda", "number", 4),
    f("mu", "number", 50),
    f("sigma", "number", 10),
    f("a", "number", 2),
    f("b", "number", 5, "upper (or x for normal lower tail)"),
    f("q", "number", 0.95, "quantile level"),
  ],
  run(i) {
    if (i.dist === "binomial") {
      need(Number.isInteger(i.n) && i.n >= 1 && i.p >= 0 && i.p <= 1, "n integer >= 1, 0<=p<=1");
      const pmf = (k) =>
          k < 0 || k > i.n
            ? 0
            : Math.exp(
                lf(i.n) -
                  lf(k) -
                  lf(i.n - k) +
                  (k ? k * Math.log(i.p) : 0) +
                  (i.n - k ? (i.n - k) * Math.log(1 - i.p) : 0),
              ),
        cdf = (k) => sum(Array.from({ length: Math.max(0, Math.floor(k) + 1) }, (_, j) => pmf(j)));
      let qk = 0;
      while (cdf(qk) < i.q && qk < i.n) qk++;
      return {
        model: `X ~ Binomial(${i.n}, ${i.p})`,
        conditions: ["fixed number of trials", "two outcomes", "constant p", "independent trials"],
        mean: round(i.n * i.p, 4),
        variance: round(i.n * i.p * (1 - i.p), 4),
        "P(X=a)": round(pmf(i.a), 6),
        "P(X<=a)": round(cdf(i.a), 6),
        "P(a<=X<=b)": round(cdf(i.b) - cdf(i.a - 1), 6),
        "P(X>b)": round(1 - cdf(i.b), 6),
        quantile: { q: i.q, smallestK: qk },
        pmfTable: Array.from({ length: i.n + 1 }, (_, k) => ({ k, p: round(pmf(k), 5) })),
      };
    }
    if (i.dist === "poisson") {
      need(i.lambda > 0, "lambda > 0");
      const pmf = (k) => (k < 0 ? 0 : Math.exp(-i.lambda + k * Math.log(i.lambda) - lf(k))),
        cdf = (k) => sum(Array.from({ length: Math.max(0, Math.floor(k) + 1) }, (_, j) => pmf(j)));
      let qk = 0;
      while (cdf(qk) < i.q && qk < 1000) qk++;
      return {
        model: `X ~ Poisson(${i.lambda})`,
        conditions: [
          "events occur independently",
          "constant average rate",
          "events cannot occur simultaneously",
        ],
        mean: i.lambda,
        variance: i.lambda,
        "P(X=a)": round(pmf(i.a), 6),
        "P(X<=a)": round(cdf(i.a), 6),
        "P(a<=X<=b)": round(cdf(i.b) - cdf(i.a - 1), 6),
        "P(X>b)": round(1 - cdf(i.b), 6),
        quantile: { q: i.q, smallestK: qk },
      };
    }
    if (i.dist === "normal") {
      need(i.sigma > 0, "sigma > 0");
      const z = (x) => (x - i.mu) / i.sigma;
      return {
        model: `X ~ Normal(${i.mu}, ${i.sigma}²)`,
        "P(X<=b)": round(ncdf(z(i.b)), 6),
        "P(X>b)": round(1 - ncdf(z(i.b)), 6),
        "P(a<=X<=b)": round(ncdf(z(i.b)) - ncdf(z(i.a)), 6),
        zScores: { a: round(z(i.a), 4), b: round(z(i.b), 4) },
        quantile: { q: i.q, x: round(i.mu + i.sigma * ninv(i.q), 4) },
        empiricalRule: {
          "±1σ": [i.mu - i.sigma, i.mu + i.sigma],
          "±2σ": [i.mu - 2 * i.sigma, i.mu + 2 * i.sigma],
        },
      };
    }
    need(false, "dist must be binomial, poisson or normal");
  },
});
