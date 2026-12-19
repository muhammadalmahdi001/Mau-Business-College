import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "PAD-103",
  lab: "PADLAB",
  title: "Stakeholder power-interest grid & engagement plan",
  summary:
    "Classifies stakeholders on power and interest into manage-closely / keep-satisfied / keep-informed / monitor quadrants, gaps current vs desired support, and produces a prioritised engagement plan.",
  fields: [
    f("stakeholders", "json", [
      { name: "Principal", power: 9, interest: 9, support: "supportive", desired: "leading" },
      {
        name: "County Education Board",
        power: 8,
        interest: 4,
        support: "neutral",
        desired: "supportive",
      },
      {
        name: "Parents Association",
        power: 5,
        interest: 8,
        support: "resistant",
        desired: "neutral",
      },
      { name: "Local suppliers", power: 2, interest: 7, support: "neutral", desired: "neutral" },
      { name: "Media", power: 3, interest: 3, support: "unaware", desired: "neutral" },
    ]),
    f("threshold", "number", 5),
  ],
  run(i) {
    const lvl = ["resistant", "unaware", "neutral", "supportive", "leading"];
    const quad = (p, n) =>
        p >= i.threshold
          ? n >= i.threshold
            ? "Manage closely"
            : "Keep satisfied"
          : n >= i.threshold
            ? "Keep informed"
            : "Monitor",
      act = {
        "Manage closely": "Involve in decisions; frequent two-way meetings",
        "Keep satisfied": "Brief concisely before key decisions; avoid overload",
        "Keep informed": "Regular updates; invite feedback; potential advocates",
        Monitor: "Light-touch monitoring",
      };
    const rows = i.stakeholders
      .map((s) => {
        need(
          lvl.includes(s.support) && lvl.includes(s.desired),
          `${s.name}: support/desired must be one of ${lvl.join(", ")}`,
        );
        const gap = lvl.indexOf(s.desired) - lvl.indexOf(s.support),
          q = quad(s.power, s.interest);
        return {
          stakeholder: s.name,
          power: s.power,
          interest: s.interest,
          quadrant: q,
          currentSupport: s.support,
          desiredSupport: s.desired,
          supportGap: gap,
          priorityScore: s.power * s.interest + Math.max(0, gap) * 10,
          engagement: act[q],
          risk:
            s.support === "resistant" && s.power >= i.threshold
              ? "HIGH: powerful and resistant"
              : gap > 1
                ? "needs a deliberate shift strategy"
                : "low",
        };
      })
      .sort((a, b) => b.priorityScore - a.priorityScore);
    return {
      plan: rows,
      quadrants: Object.fromEntries(
        ["Manage closely", "Keep satisfied", "Keep informed", "Monitor"].map((q) => [
          q,
          rows.filter((r) => r.quadrant === q).map((r) => r.stakeholder),
        ]),
      ),
      topPriority: rows[0].stakeholder,
    };
  },
});
