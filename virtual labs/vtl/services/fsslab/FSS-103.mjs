import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const Phi = (z) => {
  const t = 1 / (1 + 0.2316419 * Math.abs(z)),
    d = 0.3989423 * Math.exp((-z * z) / 2),
    p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
};
export default svc({
  id: "FSS-103",
  lab: "FSSLAB",
  title: "A/B test: two-proportion z-test, lift and required sample size",
  summary:
    "Tests whether a variant's conversion rate differs from control using a pooled two-proportion z-test with confidence interval for the lift, and computes the sample size needed to detect a given minimum effect.",
  fields: [
    f("controlVisitors", "number", 4800),
    f("controlConversions", "number", 240),
    f("variantVisitors", "number", 4750),
    f("variantConversions", "number", 285),
    f("alpha", "number", 0.05),
    f("power", "number", 0.8),
    f("minimumDetectableLiftPct", "number", 10),
  ],
  run(i) {
    need(
      i.controlVisitors > 0 &&
        i.variantVisitors > 0 &&
        i.controlConversions <= i.controlVisitors &&
        i.variantConversions <= i.variantVisitors,
      "conversions<=visitors",
    );
    const p1 = i.controlConversions / i.controlVisitors,
      p2 = i.variantConversions / i.variantVisitors,
      pp = (i.controlConversions + i.variantConversions) / (i.controlVisitors + i.variantVisitors),
      se = Math.sqrt(pp * (1 - pp) * (1 / i.controlVisitors + 1 / i.variantVisitors)),
      z = (p2 - p1) / se,
      p = 2 * (1 - Phi(Math.abs(z))),
      seU = Math.sqrt((p1 * (1 - p1)) / i.controlVisitors + (p2 * (1 - p2)) / i.variantVisitors),
      zc = Math.abs(inv(1 - i.alpha / 2)),
      za = zc,
      zb = inv(i.power),
      pm = p1 * (1 + i.minimumDetectableLiftPct / 100),
      nReq = Math.ceil(
        (za * Math.sqrt(2 * ((p1 + pm) / 2) * (1 - (p1 + pm) / 2)) +
          zb * Math.sqrt(p1 * (1 - p1) + pm * (1 - pm))) **
          2 /
          (pm - p1) ** 2,
      );
    return {
      controlRatePct: round(p1 * 100, 3),
      variantRatePct: round(p2 * 100, 3),
      absoluteDifference_pp: round((p2 - p1) * 100, 3),
      relativeLiftPct: round(((p2 - p1) / p1) * 100, 2),
      z: round(z, 3),
      pValue: round(p, 5),
      confidenceIntervalDifference_pp: [
        round((p2 - p1 - zc * seU) * 100, 3),
        round((p2 - p1 + zc * seU) * 100, 3),
      ],
      significant: p < i.alpha,
      decision:
        p < i.alpha
          ? p2 > p1
            ? "Variant better: ship"
            : "Variant WORSE: reject"
          : "Not significant: keep collecting data or accept no difference",
      sampleSizePerArmToDetect: {
        liftPct: i.minimumDetectableLiftPct,
        perArm: nReq,
        enoughForThisTest: Math.min(i.controlVisitors, i.variantVisitors) >= nReq,
      },
      warnings: [
        'Fix the sample size in advance: stopping the moment p < alpha ("peeking") inflates false positives.',
        "Testing many variants requires a multiple-comparison correction.",
      ],
    };
    function inv(q) {
      let lo = -8,
        hi = 8;
      for (let k = 0; k < 80; k++) {
        const m = (lo + hi) / 2;
        Phi(m) < q ? (lo = m) : (hi = m);
      }
      return (lo + hi) / 2;
    }
  },
});
