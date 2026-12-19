import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
const band = (s) => (s >= 17 ? "Critical" : s >= 10 ? "High" : s >= 5 ? "Medium" : "Low");
export default svc({
  id: "CYB-003",
  lab: "CYBLAB",
  title: "Risk register with residual scoring",
  summary:
    "Scores risks on a 5×5 matrix, applies control effectiveness to compute residual likelihood/score, compares with risk appetite and flags untreated critical risks.",
  fields: [
    f("appetiteScore", "number", 9),
    f("risks", "json", [
      {
        id: "R1",
        asset: "Student records DB",
        threat: "SQL injection",
        likelihood: 4,
        impact: 5,
        controls: [
          { name: "Parameterised queries", eff: 0.6 },
          { name: "WAF", eff: 0.3 },
        ],
        treatment: "mitigate",
      },
      {
        id: "R2",
        asset: "Lab PCs",
        threat: "Ransomware",
        likelihood: 3,
        impact: 4,
        controls: [],
        treatment: "",
      },
      {
        id: "R3",
        asset: "Website",
        threat: "Defacement",
        likelihood: 2,
        impact: 2,
        controls: [{ name: "Patching", eff: 0.5 }],
        treatment: "accept",
      },
    ]),
  ],
  run(i) {
    const rows = i.risks.map((r) => {
      need(
        [r.likelihood, r.impact].every((x) => Number.isInteger(x) && x >= 1 && x <= 5),
        `${r.id}: likelihood/impact 1-5`,
      );
      const eff =
          1 -
          (r.controls || []).reduce((p, c) => {
            need(c.eff >= 0 && c.eff <= 1, `${r.id}: control effectiveness 0-1`);
            return p * (1 - c.eff);
          }, 1),
        inh = r.likelihood * r.impact,
        rl = Math.max(1, Math.round(r.likelihood * (1 - eff))),
        res = rl * r.impact;
      return {
        id: r.id,
        asset: r.asset,
        threat: r.threat,
        inherent: { score: inh, rating: band(inh) },
        combinedControlEffectiveness: round(eff, 2),
        residual: { likelihood: rl, score: res, rating: band(res) },
        withinAppetite: res <= i.appetiteScore,
        treatment: r.treatment || "NONE",
        flags: [
          !r.treatment && inh >= 10 && "High/critical inherent risk has no treatment decision",
          r.treatment === "accept" &&
            res > i.appetiteScore &&
            "Accepting a risk above appetite needs formal sign-off",
          r.treatment === "mitigate" &&
            res > i.appetiteScore &&
            "Mitigation insufficient: residual still above appetite",
        ].filter(Boolean),
      };
    });
    return {
      register: rows.sort((a, b) => b.residual.score - a.residual.score),
      aboveAppetite: rows.filter((r) => !r.withinAppetite).map((r) => r.id),
      heatmap: Object.fromEntries(
        ["Low", "Medium", "High", "Critical"].map((b) => [
          b,
          rows.filter((r) => r.residual.rating === b).length,
        ]),
      ),
    };
  },
});
