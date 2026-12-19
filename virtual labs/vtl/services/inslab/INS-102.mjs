import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "INS-102",
  lab: "INSLAB",
  title: "Experience rating & credibility-weighted premium (Bühlmann)",
  summary:
    "Estimates the Bühlmann credibility factor from group claims data (expected process variance and variance of hypothetical means) and blends each group's own experience with the collective mean to produce a credibility premium.",
  fields: [
    f(
      "groups",
      "json",
      {
        Schools: [12, 15, 11, 14, 13],
        Transport: [30, 45, 22, 51, 38],
        Retail: [8, 9, 7, 10, 8],
        Farming: [20, 18, 40, 15, 33],
      },
      "annual claim cost per exposure unit by year",
    ),
  ],
  run(i) {
    const names = Object.keys(i.groups),
      r = names.length,
      n = i.groups[names[0]].length;
    need(
      r >= 2 && n >= 2 && names.every((k) => i.groups[k].length === n),
      "need >= 2 groups with the same number (>=2) of years",
    );
    const mean = (a) => sum(a) / a.length,
      Xi = names.map((k) => mean(i.groups[k])),
      X = mean(Xi),
      s2 = mean(names.map((k, j) => sum(i.groups[k].map((x) => (x - Xi[j]) ** 2)) / (n - 1))),
      vhm = sum(Xi.map((x) => (x - X) ** 2)) / (r - 1) - s2 / n,
      a = Math.max(0, vhm),
      kk = a > 0 ? s2 / a : Infinity,
      Z = a > 0 ? n / (n + kk) : 0;
    return {
      collectiveMean: round(X, 3),
      expectedProcessVariance_EPV: round(s2, 3),
      varianceOfHypotheticalMeans_VHM: round(a, 3),
      kappa: kk === Infinity ? null : round(kk, 3),
      credibilityFactorZ: round(Z, 4),
      interpretation:
        Z > 0.7
          ? "High credibility: groups differ more than random noise, rate on own experience"
          : Z < 0.3
            ? "Low credibility: lean on the collective rate"
            : "Moderate credibility: blend",
      groups: names.map((k, j) => ({
        group: k,
        ownMean: round(Xi[j], 2),
        credibilityPremium: round(Z * Xi[j] + (1 - Z) * X, 2),
        adjustmentVsCollectivePct: round(((Z * Xi[j] + (1 - Z) * X) / X - 1) * 100, 1),
      })),
      note: "Bühlmann (equal exposure) model. With VHM estimated <= 0 the groups are statistically indistinguishable and Z = 0.",
    };
  },
});
