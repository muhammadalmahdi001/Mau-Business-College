import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const GR = [
  [80, "A", 4],
  [70, "B", 3],
  [60, "C", 2],
  [50, "D", 1],
  [0, "E", 0],
];
export default svc({
  id: "AUT-207",
  lab: "AUTLAB",
  title:
    "Term report-card compiler: weighted unit marks, grade points, GPA, class rank & progression decision",
  summary:
    "Compiles each learner's report card from the gradebook: weighted marks per unit from continuous assessment and exam, letter grades and grade points on the grading scale, credit-weighted GPA, class rank with ties, supplementary or retake flags below the pass mark and a progression decision, saving the cards for the portal to publish.",
  actor: "admin",
  stateful: true,
  fields: [
    f("term", "text", "2026-T3"),
    f("gradebook", "json", {}, "empty = use the gradebook pushed by the portal"),
    f("passMark", "number", 50),
    f("scale", "json", GR),
    f("credits", "json", { Networking: 4, Databases: 3, Maths: 3 }),
    f("minGpaToProgress", "number", 1.5),
    f("save", "text", "yes", "save", ["yes", "no"]),
  ],
  auto: { every: "1d", input: {} },
  run(i, ctx) {
    const G = Object.keys(i.gradebook).length
      ? i.gradebook
      : ctx.sys.get("gradebook") || {
          S001: {
            Networking: [
              { weight: 40, mark: 70 },
              { weight: 60, mark: 64 },
            ],
            Databases: [
              { weight: 40, mark: 82 },
              { weight: 60, mark: 77 },
            ],
            Maths: [
              { weight: 40, mark: 45 },
              { weight: 60, mark: 41 },
            ],
          },
          S002: {
            Networking: [
              { weight: 40, mark: 88 },
              { weight: 60, mark: 91 },
            ],
            Databases: [
              { weight: 40, mark: 72 },
              { weight: 60, mark: 69 },
            ],
            Maths: [
              { weight: 40, mark: 66 },
              { weight: 60, mark: 58 },
            ],
          },
          S003: {
            Networking: [
              { weight: 40, mark: 55 },
              { weight: 60, mark: 48 },
            ],
            Databases: [
              { weight: 40, mark: 62 },
              { weight: 60, mark: 50 },
            ],
            Maths: [
              { weight: 40, mark: 52 },
              { weight: 60, mark: 49 },
            ],
          },
        };
    const scale = [...i.scale].sort((a, b) => b[0] - a[0]);
    need(Object.keys(G).length >= 1 && scale.length >= 2, "gradebook and a grade scale required");
    const grade = (m) => scale.find((s) => m >= s[0]);
    const cards = Object.entries(G)
      .map(([learner, units]) => {
        let cr = 0,
          pts = 0;
        const rows = Object.entries(units).map(([u, parts]) => {
          const w = parts.reduce((a, p) => a + p.weight, 0);
          need(Math.abs(w - 100) < 1e-9, `${learner}/${u}: weights must total 100 (got ${w})`);
          need(
            parts.every((p) => p.mark >= 0 && p.mark <= 100),
            `${learner}/${u}: marks 0-100`,
          );
          const mark = parts.reduce((a, p) => a + (p.mark * p.weight) / 100, 0),
            g = grade(mark),
            c = i.credits[u] ?? 3;
          cr += c;
          pts += g[2] * c;
          return {
            unit: u,
            finalMark: round(mark, 1),
            grade: g[1],
            gradePoints: g[2],
            credits: c,
            status: mark >= i.passMark ? "PASS" : "FAIL: supplementary/retake",
          };
        });
        const gpa = cr ? pts / cr : 0,
          fails = rows.filter((r) => r.status.startsWith("FAIL"));
        return {
          learner,
          term: i.term,
          units: rows,
          averageMark: round(rows.reduce((a, r) => a + r.finalMark, 0) / rows.length, 1),
          gpa: round(gpa, 2),
          failedUnits: fails.map((r) => r.unit),
          decision:
            fails.length === 0 && gpa >= i.minGpaToProgress
              ? "PROGRESS"
              : gpa >= i.minGpaToProgress
                ? "PROGRESS WITH SUPPLEMENTARY EXAMS"
                : "REPEAT / ACADEMIC REVIEW",
        };
      })
      .sort((a, b) => b.averageMark - a.averageMark);
    let rank = 0,
      prev = null;
    cards.forEach((c, k) => {
      if (c.averageMark !== prev) rank = k + 1;
      c.rank = rank;
      c.of = cards.length;
      prev = c.averageMark;
    });
    if (i.save === "yes") {
      ctx.sys.put(`reportcards:${i.term}`, cards);
      ctx.emit("reportcards.compiled", { term: i.term, learners: cards.length });
    }
    return {
      term: i.term,
      learners: cards.length,
      cards,
      classAverage: round(cards.reduce((a, c) => a + c.averageMark, 0) / cards.length, 1),
      progressing: cards.filter((c) => c.decision === "PROGRESS").length,
      needingSupplementary: cards.filter((c) => c.decision.includes("SUPPLEMENTARY")).length,
      atRiskOfRepeating: cards.filter((c) => c.decision.startsWith("REPEAT")).map((c) => c.learner),
      saved: i.save === "yes",
      note: "Rank uses average mark with ties sharing a rank. Grade boundaries and the pass mark are institutional policy: set them from the approved regulations.",
    };
  },
});
