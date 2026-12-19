import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AIL-206",
  lab: "AILAB",
  title:
    "Collaborative-filtering recommender: user similarity, predictions & leave-one-out RMSE vs baselines",
  summary:
    "Predicts missing ratings with mean-centred user-based collaborative filtering (cosine similarity over co-rated items, top-k neighbours), recommends the best unseen items for a target user and measures honest accuracy by hiding each known rating in turn and comparing RMSE with the global-mean and user-mean baselines.",
  fields: [
    f("ratings", "json", {
      Amina: { Cloud: 5, Python: 4, SQL: 1, Excel: 2 },
      Brian: { Cloud: 4, Python: 5, SQL: 2, Networks: 1 },
      Chao: { Cloud: 1, SQL: 5, Excel: 5, Networks: 4 },
      Dee: { Python: 2, SQL: 4, Excel: 5, Networks: 5 },
      Eli: { Cloud: 5, Python: 4, Networks: 2 },
    }),
    f("target", "text", "Eli"),
    f("k", "number", 2),
    f("top", "number", 3),
  ],
  run(i) {
    const U = Object.keys(i.ratings);
    need(U.length >= 3 && U.includes(i.target) && i.k >= 1, "need >= 3 users including the target");
    const items = [...new Set(U.flatMap((u) => Object.keys(i.ratings[u])))].sort();
    const mean = (R, u) => {
        const v = Object.values(R[u]);
        return v.reduce((a, b) => a + b, 0) / v.length;
      },
      sim = (R, a, b) => {
        const co = Object.keys(R[a]).filter((x) => x in R[b]);
        if (co.length < 2) return 0;
        const ma = mean(R, a),
          mb = mean(R, b);
        let d = 0,
          na = 0,
          nb = 0;
        for (const x of co) {
          const p = R[a][x] - ma,
            q = R[b][x] - mb;
          d += p * q;
          na += p * p;
          nb += q * q;
        }
        return na && nb ? d / Math.sqrt(na * nb) : 0;
      };
    const predict = (R, u, item) => {
      const mu = mean(R, u),
        nb = U.filter((v) => v !== u && item in R[v])
          .map((v) => ({ v, s: sim(R, u, v) }))
          .filter((x) => x.s > 0)
          .sort((a, b) => b.s - a.s)
          .slice(0, i.k);
      if (!nb.length) return { p: mu, via: [] };
      const num = nb.reduce((a, x) => a + x.s * (R[x.v][item] - mean(R, x.v)), 0),
        den = nb.reduce((a, x) => a + Math.abs(x.s), 0);
      return {
        p: Math.min(5, Math.max(1, mu + num / den)),
        via: nb.map((x) => `${x.v} (sim ${round(x.s, 2)})`),
      };
    };
    const all = U.flatMap((u) => Object.entries(i.ratings[u]).map(([it, r]) => ({ u, it, r }))),
      gm = all.reduce((a, x) => a + x.r, 0) / all.length;
    let se = 0,
      seU = 0,
      seG = 0,
      n = 0;
    for (const { u, it, r } of all) {
      if (Object.keys(i.ratings[u]).length < 2) continue;
      const R = structuredClone(i.ratings);
      delete R[u][it];
      const p = predict(R, u, it).p;
      se += (p - r) ** 2;
      seU += (mean(R, u) - r) ** 2;
      seG += (gm - r) ** 2;
      n++;
    }
    const unseen = items
      .filter((it) => !(it in i.ratings[i.target]))
      .map((it) => ({ item: it, ...predict(i.ratings, i.target, it) }))
      .sort((a, b) => b.p - a.p);
    return {
      users: U.length,
      items: items.length,
      density: round((all.length / (U.length * items.length)) * 100, 1),
      similarityToTarget: U.filter((u) => u !== i.target)
        .map((u) => ({ user: u, similarity: round(sim(i.ratings, i.target, u), 3) }))
        .sort((a, b) => b.similarity - a.similarity),
      recommendations: unseen
        .slice(0, i.top)
        .map((x) => ({ item: x.item, predictedRating: round(x.p, 2), because: x.via })),
      leaveOneOut: {
        cases: n,
        rmseCollaborativeFiltering: round(Math.sqrt(se / n), 3),
        rmseUserMeanBaseline: round(Math.sqrt(seU / n), 3),
        rmseGlobalMeanBaseline: round(Math.sqrt(seG / n), 3),
        beatsBaselines: se < seU && se < seG,
      },
      caveat:
        "With very sparse data neighbours share few items and CF can lose to the user-mean baseline: report that honestly. New users and items have no history (cold start).",
    };
  },
});
