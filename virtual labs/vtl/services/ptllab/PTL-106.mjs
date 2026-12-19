import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { words, STOP } from "../../core/lib/text.mjs";
export default svc({
  id: "PTL-106",
  lab: "PTLLAB",
  title: "Curriculum unit-to-feature auto-mapper (TF-IDF over service descriptions)",
  summary:
    "Maps curriculum units/learning outcomes (supplied by the portal) to the lab services that practise them by TF-IDF cosine similarity against every service's title and summary, listing the best matches per unit and units with no adequate coverage.",
  actor: "admin",
  fields: [
    f("units", "json", [
      {
        code: "UNIT-NET-1",
        title: "Configure routing protocols and compute shortest paths",
        outcomes: ["OSPF link-state routing", "subnet and summarise addresses"],
      },
      {
        code: "UNIT-DB-1",
        title: "Normalise relational databases",
        outcomes: ["functional dependencies", "write SQL queries"],
      },
      { code: "UNIT-ART-1", title: "Underwater basket weaving", outcomes: ["reed selection"] },
    ]),
    f("topN", "number", 3),
    f("minScore", "number", 0.08),
  ],
  run(i, ctx) {
    need(i.topN >= 1 && i.topN <= 10, "topN 1-10");
    const tok = (t) =>
        words(t)
          .filter((w) => w.length > 2 && !STOP.has(w))
          .map((w) => w.replace(/(ing|ed|es|s)$/, "")),
      docs = [...ctx.registry.values()].map((m) => ({
        id: m.id,
        title: m.title,
        toks: tok(`${m.title} ${m.title} ${m.summary}`),
      })),
      df = new Map();
    for (const d of docs) for (const w of new Set(d.toks)) df.set(w, (df.get(w) || 0) + 1);
    const N = docs.length,
      idf = (w) => Math.log((N + 1) / ((df.get(w) || 0) + 1)) + 1,
      vec = (toks) => {
        const tf = new Map();
        toks.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1));
        const v = new Map();
        for (const [w, c] of tf) v.set(w, (1 + Math.log(c)) * idf(w));
        const n = Math.sqrt([...v.values()].reduce((a, b) => a + b * b, 0));
        for (const [w, x] of v) v.set(w, x / (n || 1));
        return v;
      },
      dv = docs.map((d) => ({ ...d, v: vec(d.toks) })),
      cos = (a, b) => {
        let s = 0;
        for (const [w, x] of a) s += x * (b.get(w) || 0);
        return s;
      };
    const rows = i.units.map((u) => {
      const q = vec(tok(`${u.title} ${(u.outcomes || []).join(" ")}`)),
        ranked = dv
          .map((d) => ({ service: d.id, title: d.title, score: round(cos(q, d.v), 3) }))
          .sort((a, b) => b.score - a.score)
          .slice(0, i.topN);
      return {
        unit: u.code,
        title: u.title,
        matches: ranked,
        coverage:
          ranked[0].score >= i.minScore * 2
            ? "GOOD"
            : ranked[0].score >= i.minScore
              ? "WEAK"
              : "NONE",
      };
    });
    return {
      servicesIndexed: N,
      units: rows,
      uncovered: rows.filter((r) => r.coverage === "NONE").map((r) => r.unit),
      warning:
        "Text similarity suggests candidates only: a curriculum officer must confirm each mapping against the official unit outcomes.",
    };
  },
});
