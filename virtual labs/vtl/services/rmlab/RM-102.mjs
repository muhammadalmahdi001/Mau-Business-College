import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "RM-102",
  lab: "RMLAB",
  title: "Metadata completeness audit (Dublin Core)",
  summary:
    "Scores records against Dublin Core elements: mandatory vs recommended completeness, controlled-vocabulary conformance, date and identifier format validity and duplicate identifiers, producing a per-record and collection quality score.",
  fields: [
    f("mandatory", "json", ["identifier", "title", "creator", "date", "type"]),
    f("recommended", "json", ["subject", "description", "format", "language", "rights"]),
    f("vocab", "json", {
      type: ["Text", "Image", "Dataset", "Sound", "Software"],
      language: ["en", "sw"],
    }),
    f("records", "json", [
      {
        identifier: "ABC-2026-001",
        title: "Annual report",
        creator: "Registrar",
        date: "2026-06-30",
        type: "Text",
        subject: "Reports",
        language: "en",
        format: "application/pdf",
      },
      {
        identifier: "ABC-2026-002",
        title: "",
        creator: "ICT Dept",
        date: "30/06/2026",
        type: "Document",
        language: "english",
      },
      {
        identifier: "ABC-2026-001",
        title: "Duplicate id",
        creator: "x",
        date: "2026-01-01",
        type: "Image",
      },
    ]),
  ],
  run(i) {
    const ids = {};
    i.records.forEach((r) => {
      ids[r.identifier] = (ids[r.identifier] || 0) + 1;
    });
    const rows = i.records.map((r, k) => {
      const prob = [];
      const miss = i.mandatory.filter((m) => r[m] === undefined || String(r[m]).trim() === ""),
        recMiss = i.recommended.filter((m) => !r[m]);
      miss.forEach((m) => prob.push(`mandatory "${m}" missing`));
      for (const [el, allowed] of Object.entries(i.vocab))
        if (r[el] && !allowed.includes(r[el]))
          prob.push(`${el} "${r[el]}" not in controlled list (${allowed.join("/")})`);
      if (r.date && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(r.date))
        prob.push(`date "${r.date}" is not ISO 8601`);
      if (r.identifier && ids[r.identifier] > 1)
        prob.push(`identifier "${r.identifier}" duplicated`);
      const score = round(
        ((i.mandatory.length - miss.length) / i.mandatory.length) * 70 +
          ((i.recommended.length - recMiss.length) / i.recommended.length) * 30 -
          prob.filter((p) => !p.includes("missing")).length * 5,
        0,
      );
      return {
        record: k + 1,
        identifier: r.identifier,
        score: Math.max(0, score),
        grade: score >= 90 ? "A" : score >= 70 ? "B" : score >= 50 ? "C" : "D",
        problems: prob,
        recommendedMissing: recMiss,
      };
    });
    return {
      records: rows,
      collectionScore: round(rows.reduce((s, r) => s + r.score, 0) / rows.length, 1),
      usableForPublication: rows.filter((r) => r.score >= 70).length,
      mostCommonProblem:
        Object.entries(
          rows
            .flatMap((r) => r.problems)
            .reduce((a, p) => {
              const key = p.replace(/"[^"]*"/g, '"…"');
              a[key] = (a[key] || 0) + 1;
              return a;
            }, {}),
        ).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
    };
  },
});
