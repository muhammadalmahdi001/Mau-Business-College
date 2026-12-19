import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Stratified sampling: proportional, Neyman and cost-optimal allocation; variance of the estimated mean vs simple random sampling.
export default svc({
  id: "STL-108",
  lab: "STATLAB",
  title: "Stratified sampling design: allocation, variance & design effect",
  summary:
    "Allocates a total sample across strata by proportional, Neyman (variance-weighted) and cost-optimal rules, computes the variance of the estimated mean under each, the gain over simple random sampling (design effect) and the sample needed for a target margin of error.",
  fields: [
    f("strata", "json", [
      { name: "Urban", N: 6000, sd: 12, cost: 4 },
      { name: "Peri-urban", N: 3000, sd: 20, cost: 6 },
      { name: "Rural", N: 1000, sd: 45, cost: 15 },
    ]),
    f("totalSample", "number", 400),
    f("targetMarginOfError", "number", 1.5),
    f("confidencePct", "number", 95),
  ],
  run(i) {
    const S = i.strata;
    need(
      Array.isArray(S) && S.length >= 2 && S.every((s) => s.N > 1 && s.sd > 0 && s.cost > 0),
      "strata need N>1, sd>0, cost>0",
    );
    const N = S.reduce((a, s) => a + s.N, 0),
      W = S.map((s) => s.N / N);
    need(
      i.totalSample >= S.length * 2 && i.totalSample < N,
      "totalSample must allow >= 2 per stratum and be < population",
    );
    const alloc = {
        proportional: S.map((s) => s.N),
        neyman: S.map((s) => s.N * s.sd),
        costOptimal: S.map((s) => (s.N * s.sd) / Math.sqrt(s.cost)),
      },
      z = { 90: 1.645, 95: 1.96, 99: 2.576 }[i.confidencePct];
    need(z, "confidencePct must be 90, 95 or 99");
    const mu = W.reduce((a, w, k) => a + w * 0, 0),
      pooledVar = S.reduce((s, x, k) => s + W[k] * x.sd ** 2, 0),
      srsVar = (pooledVar / i.totalSample) * (1 - i.totalSample / N);
    const rows = Object.entries(alloc).map(([name, w]) => {
      const t = w.reduce((a, b) => a + b, 0),
        n = w.map((x) => Math.max(2, Math.round((x / t) * i.totalSample))),
        v = S.reduce((s, x, k) => s + ((W[k] ** 2 * x.sd ** 2) / n[k]) * (1 - n[k] / x.N), 0),
        cost = S.reduce((s, x, k) => s + n[k] * x.cost, 0);
      return {
        method: name,
        allocation: Object.fromEntries(S.map((x, k) => [x.name, n[k]])),
        totalN: n.reduce((a, b) => a + b, 0),
        varianceOfMean: round(v, 5),
        standardError: round(Math.sqrt(v), 4),
        marginOfError: round(z * Math.sqrt(v), 3),
        designEffectVsSRS: round(v / srsVar, 3),
        fieldCost: round(cost, 0),
      };
    });
    const V0 = (i.targetMarginOfError / z) ** 2,
      nNeyman = Math.ceil(
        S.reduce((x, y) => x + y.N * y.sd, 0) ** 2 /
          (N * N * V0 + S.reduce((x, y) => x + y.N * y.sd ** 2, 0)),
      );
    return {
      populationSize: N,
      strataShares: Object.fromEntries(S.map((x, k) => [x.name, round(W[k], 3)])),
      srsVarianceForReference: round(srsVar, 5),
      designs: rows,
      bestForPrecision: [...rows].sort((a, b) => a.varianceOfMean - b.varianceOfMean)[0].method,
      sampleNeededForTargetMargin_Neyman: nNeyman,
      advice:
        "Neyman gives more sample to big, variable strata (rural here); proportional is simplest; cost-optimal trades precision for fieldwork cost. Standard deviations come from a pilot or past surveys.",
    };
  },
});
