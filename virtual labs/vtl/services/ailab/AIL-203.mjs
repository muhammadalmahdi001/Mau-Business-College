import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { pearson } from "../../core/stats.mjs";
export default svc({
  id: "AIL-203",
  lab: "AILAB",
  title:
    "Hierarchical clustering: single / complete / average linkage, dendrogram merges & cophenetic fit",
  summary:
    "Builds an agglomerative clustering tree from labelled points, listing every merge with its linkage distance and member sets, cuts the tree into k clusters, orders the leaves for a dendrogram and measures how faithfully each linkage preserves the original distances (cophenetic correlation).",
  fields: [
    f("points", "json", {
      A: [1, 1],
      B: [1.5, 2],
      C: [3, 4],
      D: [5, 7],
      E: [3.5, 5],
      F: [4.5, 5],
      G: [3.5, 4.5],
    }),
    f("linkage", "text", "average", "linkage", ["single", "complete", "average"]),
    f("k", "number", 3),
  ],
  run(i) {
    const names = Object.keys(i.points),
      n = names.length;
    need(
      n >= 3 &&
        n <= 60 &&
        names.every(
          (k) =>
            Array.isArray(i.points[k]) &&
            i.points[k].length >= 1 &&
            i.points[k].every(Number.isFinite),
        ),
      "3-60 points with numeric coordinates",
    );
    need(Number.isInteger(i.k) && i.k >= 1 && i.k <= n, `k in 1..${n}`);
    const d = (a, b) => Math.hypot(...i.points[a].map((v, j) => v - i.points[b][j])),
      D0 = names.map((a) => names.map((b) => d(a, b)));
    const run = (link) => {
      let cl = names.map((x) => [x]);
      const merges = [],
        coph = names.map(() => names.map(() => 0)),
        dist = (A, B) => {
          const v = A.flatMap((a) => B.map((b) => D0[names.indexOf(a)][names.indexOf(b)]));
          return link === "single"
            ? Math.min(...v)
            : link === "complete"
              ? Math.max(...v)
              : v.reduce((s, x) => s + x, 0) / v.length;
        };
      while (cl.length > 1) {
        let best = null;
        for (let a = 0; a < cl.length; a++)
          for (let b = a + 1; b < cl.length; b++) {
            const h = dist(cl[a], cl[b]);
            if (!best || h < best.h - 1e-12) best = { a, b, h };
          }
        const A = cl[best.a],
          B = cl[best.b];
        for (const x of A)
          for (const y of B) {
            coph[names.indexOf(x)][names.indexOf(y)] = coph[names.indexOf(y)][names.indexOf(x)] =
              best.h;
          }
        merges.push({
          step: merges.length + 1,
          merged: `{${A.join(",")}} + {${B.join(",")}}`,
          height: round(best.h, 4),
          size: A.length + B.length,
        });
        cl = [...cl.filter((_, q) => q !== best.a && q !== best.b), [...A, ...B]];
      }
      const xs = [],
        ys = [];
      for (let a = 0; a < n; a++)
        for (let b = a + 1; b < n; b++) {
          xs.push(D0[a][b]);
          ys.push(coph[a][b]);
        }
      return { merges, cophenetic: pearson(xs, ys) };
    };
    const main = run(i.linkage);
    let cl = names.map((x) => [x]);
    for (const m of main.merges.slice(0, n - i.k)) {
      const [A, B] = m.merged.match(/\{([^}]*)\}/g).map((s) => s.slice(1, -1).split(","));
      cl = [...cl.filter((c) => c.join() !== A.join() && c.join() !== B.join()), [...A, ...B]];
    }
    return {
      linkage: i.linkage,
      merges: main.merges,
      cutAtK: i.k,
      clusters: cl.map((c) => c.sort()),
      copheneticCorrelation: round(main.cophenetic, 4),
      compareLinkages: Object.fromEntries(
        ["single", "complete", "average"].map((l) => [l, round(run(l).cophenetic, 4)]),
      ),
      reading:
        "Single linkage chains clusters together, complete linkage makes compact ones, average is a compromise. A large jump in merge height suggests the natural number of clusters; cophenetic correlation near 1 means the tree preserves distances well. Scale features first when units differ.",
    };
  },
});
