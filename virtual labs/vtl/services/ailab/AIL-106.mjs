import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { words, STOP, tfidf, cosine } from "../../core/lib/text.mjs";
// Retrieval evaluation (the retrieval half of RAG): TF-IDF cosine vs BM25 with P@k, Recall@k, MRR, nDCG.
const bm25 = (docs, q, k1 = 1.5, b = 0.75) => {
  const T = docs.map((d) => words(d).filter((w) => !STOP.has(w))),
    N = docs.length,
    avg = T.reduce((s, t) => s + t.length, 0) / N,
    df = new Map();
  T.forEach((t) => new Set(t).forEach((w) => df.set(w, (df.get(w) || 0) + 1)));
  return T.map((t) => {
    const tf = new Map();
    t.forEach((w) => tf.set(w, (tf.get(w) || 0) + 1));
    return words(q)
      .filter((w) => !STOP.has(w))
      .reduce((s, w) => {
        const f0 = tf.get(w) || 0;
        if (!f0) return s;
        const idf = Math.log(1 + (N - df.get(w) + 0.5) / (df.get(w) + 0.5));
        return s + (idf * f0 * (k1 + 1)) / (f0 + k1 * (1 - b + (b * t.length) / avg));
      }, 0);
  });
};
const metrics = (rank, rel, k) => {
  const top = rank.slice(0, k),
    hit = top.filter((d) => rel.includes(d)).length,
    rr = rank.findIndex((d) => rel.includes(d));
  const dcg = top.reduce((s, d, p) => s + (rel.includes(d) ? 1 / Math.log2(p + 2) : 0), 0),
    ideal = Array.from({ length: Math.min(rel.length, k) }, (_, p) => 1 / Math.log2(p + 2)).reduce(
      (a, b) => a + b,
      0,
    );
  return {
    p: hit / k,
    r: hit / rel.length,
    rr: rr < 0 ? 0 : 1 / (rr + 1),
    ndcg: ideal ? dcg / ideal : 0,
  };
};
export default svc({
  id: "AIL-106",
  lab: "AILAB",
  title: "Search & retrieval evaluation: TF-IDF vs BM25 (P@k, recall, MRR, nDCG)",
  summary:
    "Indexes a document set, ranks it for labelled queries with TF-IDF cosine and BM25, and computes precision@k, recall@k, MRR and nDCG so learners can measure whether a retrieval step (as used before an LLM answers) actually finds the right passages.",
  fields: [
    f("docs", "json", {
      d1: "Subnetting divides a network into smaller subnets using a subnet mask",
      d2: "A VLAN separates broadcast domains on a switch using tags",
      d3: "Normalisation removes redundancy in database tables using functional dependencies",
      d4: "The DHCP server leases IP addresses to clients for a fixed time",
      d5: "A firewall filters traffic with rules that permit or deny packets",
      d6: "Backups should follow the 3-2-1 rule with offsite copies",
    }),
    f("queries", "json", [
      { q: "how do I split a network into subnets", relevant: ["d1"] },
      { q: "dynamic IP address lease", relevant: ["d4"] },
      { q: "block or allow packets", relevant: ["d5"] },
      { q: "remove duplicate data in tables", relevant: ["d3"] },
    ]),
    f("k", "number", 3),
  ],
  run(i) {
    const ids = Object.keys(i.docs),
      D = ids.map((k) => i.docs[k]);
    need(ids.length >= 3 && i.k >= 1 && i.k <= ids.length, "need >= 3 docs and 1 <= k <= docs");
    const T = tfidf(D),
      per = i.queries.map((q) => {
        const qv = tfidf([...D, q.q]).vec,
          tv = D.map((_, n) => cosine(qv[D.length], qv[n])),
          bm = bm25(D, q.q),
          rk = (s) =>
            ids
              .map((id, n) => [id, s[n]])
              .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
              .map((x) => x[0]);
        return {
          query: q.q,
          relevant: q.relevant,
          tfidf: { ranking: rk(tv).slice(0, i.k), ...metrics(rk(tv), q.relevant, i.k) },
          bm25: { ranking: rk(bm).slice(0, i.k), ...metrics(rk(bm), q.relevant, i.k) },
        };
      }),
      avg = (m, key) => round(per.reduce((s, x) => s + x[m][key], 0) / per.length, 3);
    return {
      perQuery: per.map((x) => ({
        query: x.query,
        relevant: x.relevant,
        tfidfTop: x.tfidf.ranking,
        bm25Top: x.bm25.ranking,
        tfidfRR: round(x.tfidf.rr, 2),
        bm25RR: round(x.bm25.rr, 2),
      })),
      summary: {
        tfidf: {
          [`P@${i.k}`]: avg("tfidf", "p"),
          [`Recall@${i.k}`]: avg("tfidf", "r"),
          MRR: avg("tfidf", "rr"),
          nDCG: avg("tfidf", "ndcg"),
        },
        bm25: {
          [`P@${i.k}`]: avg("bm25", "p"),
          [`Recall@${i.k}`]: avg("bm25", "r"),
          MRR: avg("bm25", "rr"),
          nDCG: avg("bm25", "ndcg"),
        },
      },
      failures: per.filter((x) => x.tfidf.rr < 1 || x.bm25.rr < 1).map((x) => x.query),
      vocabularySize: T.df.size,
      lesson:
        'Lexical retrieval misses paraphrases ("split" vs "divide"): that is why hybrid or embedding retrieval is used. Always measure retrieval separately from answer quality.',
    };
  },
});
