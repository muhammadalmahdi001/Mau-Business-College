import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ATT-103",
  lab: "ATTLAB",
  title: "Competency coverage matrix: required vs evidenced skills per student",
  summary:
    "Matches the competencies a programme requires against the tasks each student has logged (tagged with competency codes), computes coverage, finds uncovered competencies and recommends which placement tasks would close the gaps.",
  fields: [
    f("required", "json", {
      C1: "Install & configure network devices",
      C2: "Maintain a database",
      C3: "Provide user support",
      C4: "Document systems",
      C5: "Apply security controls",
    }),
    f("minEvidence", "number", 2),
    f("students", "json", {
      S1: { C1: 3, C3: 5, C4: 1 },
      S2: { C2: 2, C3: 2, C4: 3, C5: 2 },
      S3: { C3: 1 },
    }),
    f("placementTasks", "json", {
      "Network team": ["C1", "C5"],
      Helpdesk: ["C3"],
      "DBA team": ["C2"],
      "Documentation project": ["C4"],
    }),
  ],
  run(i) {
    const codes = Object.keys(i.required);
    const rows = Object.entries(i.students).map(([s, ev]) => {
      for (const k of Object.keys(ev)) need(i.required[k], `${s}: unknown competency ${k}`);
      const covered = codes.filter((c) => (ev[c] || 0) >= i.minEvidence),
        thin = codes.filter((c) => ev[c] > 0 && ev[c] < i.minEvidence),
        none = codes.filter((c) => !ev[c]),
        gaps = [...thin, ...none],
        rec = [
          ...new Set(
            gaps.flatMap((g) =>
              Object.entries(i.placementTasks)
                .filter(([, cs]) => cs.includes(g))
                .map(([t]) => t),
            ),
          ),
        ];
      return {
        student: s,
        coveragePct: round((covered.length / codes.length) * 100, 0),
        competent: covered,
        insufficientEvidence: thin.map((c) => `${c} (${ev[c]}/${i.minEvidence})`),
        notEvidenced: none,
        recommendedRotation: rec,
        status:
          covered.length === codes.length
            ? "COMPLETE"
            : covered.length >= codes.length * 0.6
              ? "on track"
              : "AT RISK",
      };
    });
    const cohort = codes.map((c) => ({
      competency: c,
      title: i.required[c],
      studentsCompetent: rows.filter((r) => r.competent.includes(c)).length,
    }));
    return {
      students: rows,
      cohortCoverage: cohort,
      weakestCompetency: [...cohort].sort((a, b) => a.studentsCompetent - b.studentsCompetent)[0]
        .competency,
      note: "Evidence counts are number of logged tasks with the competency tag: assessor judgement still decides competence.",
    };
  },
});
