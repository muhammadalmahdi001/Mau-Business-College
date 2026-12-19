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
export default svc({
  id: "STL-013",
  lab: "STATLAB",
  title: "Sample-size calculation with stated assumptions",
  summary:
    "Sample size for estimating a mean or a proportion: margin of error, confidence, variability, finite-population correction, design effect and non-response inflation; lists assumptions.",
  fields: [
    f("target", "text", "proportion", "mean | proportion"),
    f("confidencePct", "number", 95),
    f("margin", "number", 0.05, "absolute error E"),
    f("proportion", "number", 0.5),
    f("sigma", "number", 12),
    f("population", "number", 3000, "0 = infinite"),
    f("designEffect", "number", 1.5),
    f("responseRatePct", "number", 80),
  ],
  run(i) {
    need(
      i.confidencePct > 50 && i.confidencePct < 100 && i.margin > 0,
      "confidence 50-100 and margin > 0",
    );
    const z = ninv(1 - (1 - i.confidencePct / 100) / 2);
    let n0;
    if (i.target === "proportion") {
      need(i.proportion > 0 && i.proportion < 1, "proportion between 0 and 1");
      n0 = (z * z * i.proportion * (1 - i.proportion)) / i.margin ** 2;
    } else {
      need(i.sigma > 0, "sigma > 0");
      n0 = ((z * i.sigma) / i.margin) ** 2;
    }
    const fpc = i.population > 0 ? n0 / (1 + (n0 - 1) / i.population) : n0,
      deff = fpc * i.designEffect,
      final = Math.ceil(deff / (i.responseRatePct / 100));
    return {
      z: round(z, 4),
      infinitePopulationN: Math.ceil(n0),
      afterFinitePopulationCorrection: Math.ceil(fpc),
      afterDesignEffect: Math.ceil(deff),
      invitesNeededAfterNonResponse: final,
      assumptions: [
        i.target === "proportion"
          ? `Expected proportion ${i.proportion} (0.5 is the conservative choice)`
          : `Population SD ≈ ${i.sigma} from pilot/literature`,
        "Simple random sampling unless design effect > 1",
        `${i.responseRatePct}% response rate`,
        "Measurement is accurate; sampling frame is complete",
      ],
    };
  },
});
