import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length,
  vr = (a) => {
    const m = mean(a);
    return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1);
  };
export default svc({
  id: "ATT-205",
  lab: "ATTLAB",
  title:
    "Assessment reliability: Cronbach's alpha, item analysis, Cohen's kappa & inter-rater agreement for supervisor ratings",
  summary:
    "Judges whether employer evaluation forms and assessor marks are trustworthy: Cronbach's alpha for the internal consistency of rating items with the effect of dropping each item, corrected item-total correlations and Cohen's kappa plus percent agreement between two assessors on pass/fail or categorical grades.",
  fields: [
    f("items", "json", ["Punctuality", "Technical skill", "Initiative", "Teamwork", "Reporting"]),
    f("ratings", "json", [
      [4, 5, 4, 4, 3],
      [3, 3, 3, 4, 3],
      [5, 5, 4, 5, 5],
      [2, 3, 2, 3, 2],
      [4, 4, 5, 4, 4],
      [3, 2, 3, 3, 2],
      [5, 4, 5, 5, 4],
      [2, 2, 3, 2, 3],
    ]),
    f("assessorA", "json", [
      "pass",
      "pass",
      "fail",
      "pass",
      "fail",
      "pass",
      "pass",
      "fail",
      "pass",
      "pass",
    ]),
    f("assessorB", "json", [
      "pass",
      "fail",
      "fail",
      "pass",
      "fail",
      "pass",
      "pass",
      "pass",
      "pass",
      "pass",
    ]),
  ],
  run(i) {
    const k = i.items.length,
      R = i.ratings;
    need(
      k >= 3 && R.length >= 5 && R.every((r) => r.length === k && r.every(Number.isFinite)),
      ">= 3 items and >= 5 rated students with every item scored",
    );
    need(
      i.assessorA.length === i.assessorB.length && i.assessorA.length >= 5,
      "assessors must rate the same >= 5 candidates",
    );
    const cols = i.items.map((_, j) => R.map((r) => r[j])),
      tot = R.map((r) => r.reduce((a, b) => a + b, 0)),
      alpha = (c) => {
        const kk = c.length,
          t = c[0].map((_, q) => c.reduce((s, col) => s + col[q], 0));
        return (kk / (kk - 1)) * (1 - c.reduce((s, col) => s + vr(col), 0) / vr(t));
      },
      a = alpha(cols),
      pear = (x, y) => {
        const mx = mean(x),
          my = mean(y);
        return (
          x.reduce((s, v, q) => s + (v - mx) * (y[q] - my), 0) /
          Math.sqrt(
            x.reduce((s, v) => s + (v - mx) ** 2, 0) * y.reduce((s, v) => s + (v - my) ** 2, 0),
          )
        );
      };
    const itemRows = i.items.map((nm, j) => {
        const rest = R.map((r) => tot[R.indexOf(r)] - r[j]),
          withoutCols = cols.filter((_, q) => q !== j);
        return {
          item: nm,
          mean: round(mean(cols[j]), 2),
          correctedItemTotalR: round(pear(cols[j], rest), 3),
          alphaIfDeleted: round(alpha(withoutCols), 3),
          flag:
            pear(cols[j], rest) < 0.3 ? "weak item: does not track the rest of the scale" : null,
        };
      }),
      cats = [...new Set([...i.assessorA, ...i.assessorB])],
      n = i.assessorA.length,
      po = i.assessorA.filter((x, q) => x === i.assessorB[q]).length / n,
      pe = cats.reduce(
        (s, c) =>
          s +
          (i.assessorA.filter((x) => x === c).length / n) *
            (i.assessorB.filter((x) => x === c).length / n),
        0,
      ),
      kappa = pe === 1 ? 1 : (po - pe) / (1 - pe),
      kr = Math.round(kappa * 1000) / 1000,
      band =
        kr < 0
          ? "worse than chance"
          : kr < 0.2
            ? "slight"
            : kr < 0.4
              ? "fair"
              : kr < 0.6
                ? "moderate"
                : kr < 0.8
                  ? "substantial"
                  : "almost perfect";
    return {
      students: R.length,
      items: k,
      cronbachAlpha: round(a, 3),
      alphaReading:
        a >= 0.9
          ? "excellent (check for redundant items)"
          : a >= 0.8
            ? "good"
            : a >= 0.7
              ? "acceptable"
              : a >= 0.6
                ? "questionable"
                : "poor: the items do not measure one thing",
      itemAnalysis: itemRows,
      raterAgreement: {
        candidates: n,
        percentAgreement: round(po * 100, 1),
        expectedByChancePct: round(pe * 100, 1),
        cohenKappa: round(kappa, 3),
        strength: band,
        disagreements: i.assessorA
          .map((x, q) =>
            x === i.assessorB[q] ? null : { candidate: q + 1, A: x, B: i.assessorB[q] },
          )
          .filter(Boolean),
      },
      advice:
        kappa < 0.6
          ? "Assessors disagree more than is safe for high-stakes decisions: hold a standardisation meeting with a marking guide and moderate borderline cases."
          : "Agreement is adequate; keep moderating a sample.",
      note: "Alpha rises with the number of items and assumes one underlying trait; kappa corrects for agreement expected by chance, which percent agreement does not.",
    };
  },
});
