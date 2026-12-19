import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
export default svc({
  id: "INS-203",
  lab: "INSLAB",
  title:
    "Aggregate claims: compound Poisson-lognormal simulation, VaR/TVaR, premium & stop-loss reinsurance",
  summary:
    "Simulates yearly aggregate claims as a Poisson number of lognormal claims, compares the simulated mean with the exact formula, reports percentiles, VaR and tail-VaR, derives the premium under expected-value and standard-deviation principles and shows how a stop-loss deductible cuts the insurer's tail and what it costs.",
  fields: [
    f("claimsPerYear", "number", 80),
    f("logMean", "number", 9),
    f("logSd", "number", 1),
    f("simulations", "number", 20000),
    f("loadingPct", "number", 15),
    f("stopLossDeductible", "number", 0, "0 = auto: 95th percentile"),
    f("seed", "text", "agg-1"),
  ],
  run(i) {
    need(
      i.claimsPerYear > 0 &&
        i.logSd > 0 &&
        i.simulations >= 1000 &&
        i.simulations <= 100000 &&
        i.loadingPct >= 0,
      "check ranges",
    );
    const r = rng(i.seed),
      pois = (l) => {
        if (l > 30) return Math.max(0, Math.round(l + Math.sqrt(l) * r.norm()));
        const L = Math.exp(-l);
        let k = 0,
          p = 1;
        do {
          k++;
          p *= r();
        } while (p > L);
        return k - 1;
      },
      S = Array.from({ length: i.simulations }, () => {
        let s = 0;
        for (let k = pois(i.claimsPerYear); k > 0; k--)
          s += Math.exp(i.logMean + i.logSd * r.norm());
        return s;
      }).sort((a, b) => a - b),
      N = S.length,
      mean = S.reduce((a, b) => a + b, 0) / N,
      sd = Math.sqrt(S.reduce((a, b) => a + (b - mean) ** 2, 0) / (N - 1)),
      q = (p) => S[Math.min(N - 1, Math.floor(p * N))],
      m1 = Math.exp(i.logMean + i.logSd ** 2 / 2),
      m2 = Math.exp(2 * i.logMean + 2 * i.logSd ** 2),
      exact = i.claimsPerYear * m1,
      exactSd = Math.sqrt(i.claimsPerYear * m2),
      tv = (p) => {
        const k = Math.floor(p * N),
          t = S.slice(k);
        return t.reduce((a, b) => a + b, 0) / t.length;
      },
      d = i.stopLossDeductible || q(0.95),
      saved = S.map((x) => Math.max(0, x - d)),
      sl = saved.reduce((a, b) => a + b, 0) / N;
    return {
      simulations: N,
      meanSimulated: round(mean, 0),
      meanExact: round(exact, 0),
      sdSimulated: round(sd, 0),
      sdExact: round(exactSd, 0),
      percentiles: {
        p50: round(q(0.5), 0),
        p90: round(q(0.9), 0),
        p95: round(q(0.95), 0),
        p99: round(q(0.99), 0),
        p995: round(q(0.995), 0),
      },
      var99: round(q(0.99), 0),
      tvar99: round(tv(0.99), 0),
      premium: {
        expectedValuePrinciple: round(exact * (1 + i.loadingPct / 100), 0),
        standardDeviationPrinciple: round(exact + (i.loadingPct / 100) * exactSd * 3, 0),
        probabilityPremiumCoversClaims: round(
          (S.filter((x) => x <= exact * (1 + i.loadingPct / 100)).length / N) * 100,
          1,
        ),
      },
      stopLoss: {
        deductible: round(d, 0),
        expectedRecovery: round(sl, 0),
        insurerNetMean: round(mean - sl, 0),
        insurerNetP99: round(q(0.99) - Math.max(0, q(0.99) - d), 0),
        reinsurancePureRisk: round(sl, 0),
        note: "the reinsurer needs more than the pure risk cost to cover its own loading and capital",
      },
      reading:
        "Heavy-tailed (lognormal) claims make the 99th percentile far above the mean: capital must cover the tail, not the average.",
    };
  },
});
