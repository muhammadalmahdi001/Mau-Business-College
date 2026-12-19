import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "EVL-014",
  lab: "EVLAB",
  title: "Moderation & second-marking analysis",
  summary:
    "Compares first and second marker scores: mean difference, bias, agreement within tolerance, outcome disagreements at the pass mark, Cohen's kappa; lists candidates needing a third marker and the agreed mark.",
  fields: [
    f("passMark", "number", 50),
    f("tolerance", "number", 5),
    f("marks", "json", [
      { candidate: "C01", m1: 62, m2: 60 },
      { candidate: "C02", m1: 48, m2: 53 },
      { candidate: "C03", m1: 75, m2: 62 },
      { candidate: "C04", m1: 55, m2: 56 },
      { candidate: "C05", m1: 40, m2: 38 },
      { candidate: "C06", m1: 52, m2: 44 },
    ]),
  ],
  run(i) {
    const M = i.marks;
    need(
      M.length >= 2 && M.every((x) => x.m1 >= 0 && x.m1 <= 100 && x.m2 >= 0 && x.m2 <= 100),
      "marks 0-100, at least 2 candidates",
    );
    const rows = M.map((x) => {
        const d = x.m1 - x.m2,
          p1 = x.m1 >= i.passMark,
          p2 = x.m2 >= i.passMark,
          third = Math.abs(d) > i.tolerance || p1 !== p2;
        return {
          candidate: x.candidate,
          m1: x.m1,
          m2: x.m2,
          difference: d,
          outcomeMarker1: p1 ? "pass" : "fail",
          outcomeMarker2: p2 ? "pass" : "fail",
          outcomeDisagreement: p1 !== p2,
          needsThirdMarker: third,
          agreedMark: third ? null : round((x.m1 + x.m2) / 2, 1),
        };
      }),
      n = M.length,
      po = rows.filter((r) => !r.outcomeDisagreement).length / n,
      p1 = rows.filter((r) => r.outcomeMarker1 === "pass").length / n,
      p2 = rows.filter((r) => r.outcomeMarker2 === "pass").length / n,
      pe = p1 * p2 + (1 - p1) * (1 - p2),
      kappa = pe === 1 ? 1 : (po - pe) / (1 - pe),
      bias = mean(rows.map((r) => r.difference));
    return {
      candidates: rows,
      meanDifference: round(bias, 2),
      markerBias:
        Math.abs(bias) > i.tolerance / 2
          ? bias > 0
            ? "Marker 1 is more generous"
            : "Marker 2 is more generous"
          : "no systematic bias",
      withinToleranceRate: round(
        (rows.filter((r) => Math.abs(r.difference) <= i.tolerance).length / n) * 100,
        0,
      ),
      outcomeAgreementRate: round(po * 100, 0),
      cohensKappa: round(kappa, 3),
      thirdMarkingRequired: rows.filter((r) => r.needsThirdMarker).map((r) => r.candidate),
    };
  },
});
