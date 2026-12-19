import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, rng, VErr } from "../../core/util.mjs";
import { sd, median, quantile, ols, pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-011",
  lab: "AILAB",
  title: "K-means clustering & segmentation",
  summary:
    "Runs seeded k-means (k-means++ init) on standardised features, reports cluster profiles, inertia, silhouette score and an elbow table across k to justify the choice of k.",
  fields: [
    f(
      "csv",
      "area",
      "spend,visits\n120,2\n135,3\n110,2\n900,12\n950,14\n880,11\n400,6\n420,7\n390,5\n130,3",
    ),
    f("k", "number", 3),
    f("seed", "text", "1"),
  ],
  run(i) {
    const { head, rows } = csv(i.csv);
    const X0 = rows.map((r) => r.map(Number));
    need(
      X0.every((r) => r.every(Number.isFinite)),
      "all columns must be numeric",
    );
    need(i.k >= 2 && i.k < X0.length, "k must be 2..n-1");
    const mu = head.map((_, c) => mean(X0.map((r) => r[c]))),
      s = head.map((_, c) => sd(X0.map((r) => r[c])) || 1),
      X = X0.map((r) => r.map((v, c) => (v - mu[c]) / s[c])),
      dist = (a, b) => Math.hypot(...a.map((v, c) => v - b[c]));
    const km = (k, seed) => {
      const r = rng(seed);
      let C = [X[Math.floor(r() * X.length)]];
      while (C.length < k) {
        const d2 = X.map((p) => Math.min(...C.map((c) => dist(p, c) ** 2))),
          tot = sum(d2);
        let u = r() * tot,
          j = 0;
        for (; j < d2.length - 1 && u > d2[j]; j++) u -= d2[j];
        C.push(X[j]);
      }
      let lab = [];
      for (let it = 0; it < 100; it++) {
        const nl = X.map((p) =>
          C.map((c) => dist(p, c)).reduce((b, d, j, a) => (d < a[b] ? j : b), 0),
        );
        const nc = C.map((c, j) => {
          const m = X.filter((_, q) => nl[q] === j);
          return m.length ? head.map((_, d) => mean(m.map((p) => p[d]))) : c;
        });
        const done = nl.every((v, q) => v === lab[q]);
        lab = nl;
        C = nc;
        if (done) break;
      }
      return { lab, C, inertia: sum(X.map((p, q) => dist(p, C[lab[q]]) ** 2)) };
    };
    const sil = (lab) =>
      mean(
        X.map((p, q) => {
          const own = X.filter((_, z) => lab[z] === lab[q] && z !== q);
          if (!own.length) return 0;
          const a = mean(own.map((o) => dist(p, o))),
            b = Math.min(
              ...[...new Set(lab)]
                .filter((l) => l !== lab[q])
                .map((l) => mean(X.filter((_, z) => lab[z] === l).map((o) => dist(p, o)))),
            );
          return (b - a) / Math.max(a, b);
        }),
      );
    const best = km(i.k, i.seed),
      elbow = [];
    for (let k = 2; k <= Math.min(6, X.length - 1); k++) {
      const m = km(k, i.seed);
      elbow.push({ k, inertia: round(m.inertia, 3), silhouette: round(sil(m.lab), 3) });
    }
    return {
      k: i.k,
      inertia: round(best.inertia, 3),
      silhouette: round(sil(best.lab), 3),
      clusters: [...Array(i.k).keys()].map((j) => ({
        cluster: j,
        size: best.lab.filter((l) => l === j).length,
        centroid: Object.fromEntries(
          head.map((h, d) => [h, round(best.C[j][d] * s[d] + mu[d], 1)]),
        ),
      })),
      assignments: best.lab,
      elbowTable: elbow,
      suggestedK: elbow.sort((a, b) => b.silhouette - a.silhouette)[0].k,
    };
  },
});
