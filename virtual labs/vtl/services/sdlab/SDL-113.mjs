import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// Function Point Analysis (IFPUG-style weights) + Basic COCOMO. Productivity/LOC-per-FP figures are INPUT ASSUMPTIONS, not facts.
const W = { EI: [3, 4, 6], EO: [4, 5, 7], EQ: [3, 4, 6], ILF: [7, 10, 15], EIF: [5, 7, 10] },
  MODE = {
    organic: [2.4, 1.05, 2.5, 0.38],
    "semi-detached": [3.0, 1.12, 2.5, 0.35],
    embedded: [3.6, 1.2, 2.5, 0.32],
  };
export default svc({
  id: "SDL-113",
  lab: "SDLAB",
  title: "Software size & effort estimation (function points + COCOMO)",
  summary:
    "Counts unadjusted function points from component counts by complexity, applies the 14-factor value adjustment, converts to KLOC via a stated language ratio and estimates effort, duration and team size with Basic COCOMO, with all assumptions printed.",
  fields: [
    f(
      "components",
      "json",
      { EI: [6, 4, 2], EO: [4, 3, 1], EQ: [5, 2, 0], ILF: [3, 2, 1], EIF: [1, 1, 0] },
      "[low, average, high] counts",
    ),
    f(
      "gsc",
      "json",
      [3, 2, 4, 3, 3, 4, 4, 2, 3, 3, 1, 2, 1, 3],
      "14 general system characteristics, each 0-5",
    ),
    f("locPerFp", "number", 50, "assumed LOC per FP for your language"),
    f("mode", "text", "organic", "", Object.keys(MODE)),
    f("hoursPerFp", "number", 10, "assumed team productivity"),
  ],
  run(i) {
    need(MODE[i.mode], "unknown mode");
    need(
      Array.isArray(i.gsc) && i.gsc.length === 14 && i.gsc.every((x) => x >= 0 && x <= 5),
      "gsc must be 14 values 0-5",
    );
    let ufp = 0;
    const lines = [];
    for (const [k, w] of Object.entries(W)) {
      const c = i.components[k];
      need(
        Array.isArray(c) && c.length === 3 && c.every((x) => x >= 0),
        `components.${k} must be [low, avg, high] counts`,
      );
      const pts = c.reduce((s, n, j) => s + n * w[j], 0);
      ufp += pts;
      lines.push({ type: k, counts: c, weights: w, points: pts });
    }
    const tdi = i.gsc.reduce((a, b) => a + b, 0),
      vaf = 0.65 + 0.01 * tdi,
      afp = ufp * vaf,
      kloc = (afp * i.locPerFp) / 1000,
      [a, b, c, d] = MODE[i.mode],
      effort = a * kloc ** b,
      tdev = c * effort ** d;
    return {
      breakdown: lines,
      unadjustedFp: ufp,
      totalDegreeOfInfluence: tdi,
      valueAdjustmentFactor: round(vaf, 2),
      adjustedFp: round(afp, 1),
      estimatedKloc: round(kloc, 2),
      cocomo: {
        mode: i.mode,
        effortPersonMonths: round(effort, 1),
        durationMonths: round(tdev, 1),
        averageTeamSize: round(effort / tdev, 1),
      },
      fpProductivityCheck: {
        effortHoursAt: i.hoursPerFp,
        personMonthsAt160h: round((afp * i.hoursPerFp) / 160, 1),
      },
      assumptions: [
        `${i.locPerFp} LOC per FP`,
        `${i.hoursPerFp} hours per FP`,
        "Basic COCOMO coefficients for the chosen mode",
        "Estimates are +/-30-50% early in a project: report a range, not a point",
      ],
      range: {
        optimisticPersonMonths: round(effort * 0.7, 1),
        pessimisticPersonMonths: round(effort * 1.5, 1),
      },
    };
  },
});
