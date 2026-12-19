import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const STOP = new Set(
  "the a an of and or to in for on at by with from is are was were be as this that it its their our your into than then have has had not will shall may can".split(
    " ",
  ),
);
const stem = (w) =>
  w.replace(/(ies)$/, "y").replace(/(ing|ed|es|s)$/, (m, g, o) => (o > 3 ? "" : m));
export default svc({
  id: "RM-202",
  lab: "RMLAB",
  title:
    "Controlled-vocabulary indexer: thesaurus term assignment with broader-term expansion & TF-IDF ranking",
  summary:
    "Assigns preferred index terms from a thesaurus to documents by matching terms and their synonyms (non-preferred terms map to the preferred term), ranks them with TF-IDF so frequent generic words do not win, adds the broader terms (BT) up the hierarchy for retrieval and reports terms the thesaurus lacks as candidates for a new term.",
  fields: [
    f("thesaurus", "json", {
      "Student records": {
        use: ["student files", "learner records", "admission files"],
        bt: "Records",
      },
      Records: { use: [], bt: null },
      Examinations: { use: ["exams", "assessment papers"], bt: "Academic administration" },
      "Academic administration": { use: [], bt: null },
      "Fee payment": { use: ["school fees", "tuition payment"], bt: "Finance" },
      Finance: { use: [], bt: null },
    }),
    f("documents", "json", {
      "DOC-1":
        "The registry holds learner records and admission files for every intake. Student files are retained for seven years.",
      "DOC-2":
        "School fees must be paid before the exams. Assessment papers are issued after tuition payment is confirmed.",
      "DOC-3": "Minutes of the library committee discuss shelving and a new reading room.",
    }),
    f("minScore", "number", 0.1),
  ],
  run(i) {
    const T = i.thesaurus;
    need(
      T && Object.keys(T).length >= 2 && i.documents && Object.keys(i.documents).length >= 1,
      "thesaurus and documents required",
    );
    for (const [k, v] of Object.entries(T))
      need(
        v.bt === null || T[v.bt],
        `"${k}" has broader term "${v.bt}" that is not in the thesaurus`,
      );
    const forms = [];
    for (const [pref, v] of Object.entries(T))
      for (const t of [pref, ...(v.use || [])])
        forms.push({
          pref,
          phrase: t.toLowerCase(),
          words: t.toLowerCase().split(/\s+/).map(stem),
        });
    const docs = Object.entries(i.documents).map(([id, tx]) => {
        const tok = (
            String(tx)
              .toLowerCase()
              .match(/[a-z]+/g) || []
          ).map(stem),
          set = new Set();
        const hits = {};
        for (const fm of forms) {
          let c = 0;
          for (let k = 0; k + fm.words.length <= tok.length; k++)
            if (fm.words.every((w, q) => tok[k + q] === w)) c++;
          if (c) hits[fm.pref] = (hits[fm.pref] || 0) + c;
        }
        return { id, tok, hits };
      }),
      N = docs.length,
      df = {};
    for (const d of docs) for (const p of Object.keys(d.hits)) df[p] = (df[p] || 0) + 1;
    const chain = (p) => {
      const o = [];
      let c = T[p]?.bt;
      while (c) {
        o.push(c);
        c = T[c].bt;
      }
      return o;
    };
    const all = new Set(forms.flatMap((f2) => f2.words));
    return {
      documents: docs.map((d) => {
        const terms = Object.entries(d.hits)
            .map(([p, c]) => ({
              term: p,
              matches: c,
              tfidf: round((c / d.tok.length) * Math.log(1 + N / df[p]) * 100, 3),
            }))
            .sort((a, b) => b.tfidf - a.tfidf)
            .filter((t) => t.tfidf >= i.minScore),
          freq = {};
        for (const w of d.tok)
          if (!STOP.has(w) && w.length > 3 && !all.has(w)) freq[w] = (freq[w] || 0) + 1;
        return {
          id: d.id,
          indexTerms: terms,
          expandedBroaderTerms: [...new Set(terms.flatMap((t) => chain(t.term)))],
          candidateNewTerms: Object.entries(freq)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 4)
            .map(([w, c]) => `${w} (${c}x)`),
          indexed: terms.length > 0,
        };
      }),
      unindexedDocuments: docs.filter((d) => !Object.keys(d.hits).length).map((d) => d.id),
      note: "Use the preferred term consistently so one concept has one access point; broader-term expansion lets a search for Records find student-record documents. Stemming here is crude: review matches before accepting.",
    };
  },
});
