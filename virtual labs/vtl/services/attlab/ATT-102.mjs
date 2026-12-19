import { svc, f } from "../../core/define.mjs";
import { need, round, sum } from "../../core/util.mjs";
export default svc({
  id: "ATT-102",
  lab: "ATTLAB",
  title: "Supervisor assessment aggregation: weighted rubric, moderation & grade",
  summary:
    "Combines workplace-supervisor and institution-supervisor rubric scores using weights, detects leniency or harshness bias by comparing each assessor's mean with the cohort mean, moderates the scores and converts them to a grade band.",
  fields: [
    f("criteria", "json", [
      { name: "Technical skill", weight: 30 },
      { name: "Professional conduct", weight: 20 },
      { name: "Initiative", weight: 15 },
      { name: "Reporting", weight: 20 },
      { name: "Teamwork", weight: 15 },
    ]),
    f("assessments", "json", [
      { student: "S1", workplace: [85, 90, 80, 75, 88], institution: [78, 82, 70, 72, 80] },
      { student: "S2", workplace: [95, 95, 92, 90, 96], institution: [68, 75, 65, 60, 72] },
      { student: "S3", workplace: [60, 70, 55, 62, 65], institution: [58, 66, 60, 55, 62] },
    ]),
    f("workplaceWeightPct", "number", 60),
    f("bands", "json", [
      [70, "Distinction"],
      [60, "Credit"],
      [50, "Pass"],
      [0, "Fail"],
    ]),
  ],
  run(i) {
    need(
      Math.abs(sum(i.criteria.map((c) => c.weight)) - 100) < 1e-6,
      "criterion weights must total 100",
    );
    const w = i.criteria.map((c) => c.weight / 100),
      sc = (a) => {
        need(
          a.length === w.length && a.every((x) => x >= 0 && x <= 100),
          "one score 0-100 per criterion",
        );
        return sum(a.map((x, k) => x * w[k]));
      },
      rows = i.assessments.map((a) => {
        const wp = sc(a.workplace),
          ins = sc(a.institution);
        return {
          student: a.student,
          workplace: round(wp, 1),
          institution: round(ins, 1),
          gap: round(wp - ins, 1),
        };
      }),
      mean = (x) => sum(x) / x.length,
      mw = mean(rows.map((r) => r.workplace)),
      mi = mean(rows.map((r) => r.institution)),
      bias = mw - mi,
      W = i.workplaceWeightPct / 100;
    const out = rows.map((r) => {
      const raw = W * r.workplace + (1 - W) * r.institution,
        mod = W * (r.workplace - bias / 2) + (1 - W) * (r.institution + bias / 2),
        final = round(mod, 1),
        band = [...i.bands].sort((a, b) => b[0] - a[0]).find(([m]) => final >= m)[1];
      return {
        ...r,
        rawComposite: round(raw, 1),
        moderatedComposite: final,
        grade: band,
        flag: Math.abs(r.gap) > 15 ? "REVIEW: assessors disagree by >15 points" : "",
      };
    });
    return {
      students: out,
      assessorMeans: {
        workplace: round(mw, 1),
        institution: round(mi, 1),
        leniencyBiasPoints: round(bias, 1),
      },
      interpretation:
        bias > 5
          ? "Workplace supervisors score noticeably higher than the institution: moderation pulls the two toward each other."
          : "Assessors broadly aligned.",
      method:
        "Moderation removes the systematic leniency gap: workplace scores are lowered and institution scores raised by half the cohort bias before weighting; flagged rows should be re-assessed, not just averaged.",
    };
  },
});
