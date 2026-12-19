import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { ncdf, ninv } from "../../core/stats.mjs";
const power = (d, n, a) => {
    const z = ninv(1 - a / 2),
      nc = d * Math.sqrt(n / 2);
    return 1 - ncdf(z - nc) + ncdf(-z - nc);
  },
  needN = (d, a, pw) => {
    const z = ninv(1 - a / 2),
      zb = ninv(pw);
    return Math.ceil(2 * ((z + zb) / d) ** 2 + (z * z) / 4);
  };
export default svc({
  id: "STL-107",
  lab: "STATLAB",
  title: "Statistical power & required sample size for a two-group comparison",
  summary:
    "Computes the power of a two-sample test for a given effect size and group size, the sample size needed for a target power, the minimum detectable effect, and a power curve, with Cohen's small/medium/large benchmarks and the cost of under-powered studies.",
  fields: [
    f("effectSizeD", "number", 0.5),
    f("alpha", "number", 0.05),
    f("targetPower", "number", 0.8),
    f("nPerGroup", "number", 30),
    f("costPerParticipant", "number", 1500),
  ],
  run(i) {
    need(
      i.effectSizeD > 0 &&
        i.alpha > 0 &&
        i.alpha < 0.5 &&
        i.targetPower > 0.5 &&
        i.targetPower < 1 &&
        i.nPerGroup >= 3,
      "effect>0, 0<alpha<0.5, 0.5<power<1, n>=3",
    );
    const n = needN(i.effectSizeD, i.alpha, i.targetPower),
      pw = power(i.effectSizeD, i.nPerGroup, i.alpha);
    let mde = 0.01;
    while (power(mde, i.nPerGroup, i.alpha) < i.targetPower && mde < 5) mde += 0.005;
    return {
      powerAtGivenN: round(pw, 3),
      typeIIErrorRisk: round(1 - pw, 3),
      interpretation:
        pw >= i.targetPower
          ? "adequately powered"
          : `UNDER-POWERED: a real effect of d=${i.effectSizeD} is missed ${round((1 - pw) * 100, 0)}% of the time`,
      requiredNPerGroup: n,
      totalParticipants: 2 * n,
      totalCost: 2 * n * i.costPerParticipant,
      minimumDetectableEffectAtGivenN: round(mde, 2),
      benchmarks: [
        { label: "small", d: 0.2 },
        { label: "medium", d: 0.5 },
        { label: "large", d: 0.8 },
      ].map((b) => ({
        ...b,
        nPerGroupFor80pct: needN(b.d, i.alpha, 0.8),
        nPerGroupFor90pct: needN(b.d, i.alpha, 0.9),
      })),
      powerCurve: [10, 20, 30, 50, 75, 100, 150, 200].map((m) => ({
        nPerGroup: m,
        power: round(power(i.effectSizeD, m, i.alpha), 3),
      })),
      note: "Normal approximation with small-sample correction; use exact t-based software for final protocol numbers. Effect size must come from prior evidence or a minimum meaningful difference, never from the result you hope for.",
    };
  },
});
