import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "RM-105",
  lab: "RMLAB",
  title: "Vital-records risk matrix & preservation priority",
  summary:
    "Scores record series on vitality, irreplaceability, hazard exposure (fire, flood, theft, decay) and protection in place, ranks them by residual risk and recommends duplication, off-site storage or conservation per series.",
  fields: [
    f("series", "json", [
      {
        name: "Student transcripts",
        vital: 5,
        irreplaceable: 4,
        exposure: { fire: 4, flood: 3, theft: 2, decay: 3 },
        protection: { fireproof: false, offsite: false, digitised: true },
      },
      {
        name: "Title deeds",
        vital: 5,
        irreplaceable: 5,
        exposure: { fire: 4, flood: 3, theft: 3, decay: 2 },
        protection: { fireproof: true, offsite: false, digitised: false },
      },
      {
        name: "Routine memos",
        vital: 1,
        irreplaceable: 1,
        exposure: { fire: 4, flood: 3, theft: 1, decay: 3 },
        protection: { fireproof: false, offsite: false, digitised: false },
      },
    ]),
  ],
  run(i) {
    const rows = i.series
      .map((s) => {
        need(
          [s.vital, s.irreplaceable, ...Object.values(s.exposure)].every((x) => x >= 1 && x <= 5),
          `${s.name}: scores must be 1-5`,
        );
        const hazard = Math.max(...Object.values(s.exposure)),
          avg = Object.values(s.exposure).reduce((a, b) => a + b, 0) / 4,
          inherent = s.vital * s.irreplaceable * ((hazard + avg) / 2),
          mitig =
            (s.protection.fireproof ? 0.25 : 0) +
            (s.protection.offsite ? 0.35 : 0) +
            (s.protection.digitised ? 0.3 : 0),
          residual = inherent * (1 - mitig),
          act = [];
        if (s.vital >= 4 && !s.protection.offsite) act.push("store a duplicate off-site");
        if (s.irreplaceable >= 4 && !s.protection.fireproof)
          act.push("move originals to fire-rated storage");
        if (s.vital >= 4 && !s.protection.digitised) act.push("digitise with verified backups");
        if (s.exposure.flood >= 3 && s.vital >= 3)
          act.push("raise storage off floor / water detection");
        return {
          series: s.name,
          inherentRisk: Math.round(inherent),
          mitigationPct: Math.round(mitig * 100),
          residualRisk: Math.round(residual),
          priority:
            residual > 60 ? "CRITICAL" : residual > 25 ? "HIGH" : residual > 8 ? "MEDIUM" : "LOW",
          mainHazard: Object.entries(s.exposure).sort((a, b) => b[1] - a[1])[0][0],
          actions: act.length ? act : ["maintain current controls"],
        };
      })
      .sort((a, b) => b.residualRisk - a.residualRisk);
    return {
      ranking: rows,
      note: "Mitigation weights are a simplifying judgement (fire-rated 25%, off-site 35%, digitised 30%): treat as prioritisation, not probability.",
    };
  },
});
