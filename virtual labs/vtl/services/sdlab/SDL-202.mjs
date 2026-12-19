import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "SDL-202",
  lab: "SDLAB",
  title:
    "Graph algorithms lab: Dijkstra, Bellman-Ford, Floyd-Warshall, Kruskal & Prim with negative-cycle detection",
  summary:
    "Runs five classic graph algorithms on the same weighted edge list and compares them: single-source shortest paths (Dijkstra refuses negative edges, Bellman-Ford detects negative cycles), all-pairs distances, and a minimum spanning tree built two ways whose totals must agree.",
  fields: [
    f("edges", "json", [
      ["A", "B", 4],
      ["A", "C", 2],
      ["B", "C", 1],
      ["B", "D", 5],
      ["C", "D", 8],
      ["C", "E", 10],
      ["D", "E", 2],
      ["D", "F", 6],
      ["E", "F", 3],
    ]),
    f("directed", "text", "no", "directed?", ["no", "yes"]),
    f("source", "text", "A"),
  ],
  run(i) {
    need(
      Array.isArray(i.edges) &&
        i.edges.length &&
        i.edges.every((e) => e.length === 3 && Number.isFinite(+e[2])),
      "edges = [[from,to,weight],...]",
    );
    const dir = i.directed === "yes",
      E = i.edges.map(([a, b, w]) => [String(a), String(b), +w]),
      V = [...new Set(E.flatMap(([a, b]) => [a, b]))].sort();
    need(V.includes(i.source), `unknown source ${i.source}`);
    const arcs = dir
        ? E
        : E.flatMap(([a, b, w]) => [
            [a, b, w],
            [b, a, w],
          ]),
      neg = E.some((e) => e[2] < 0);
    const path = (prev, t) => {
      const p = [t];
      while (prev[p[0]] !== undefined && prev[p[0]] !== null) p.unshift(prev[p[0]]);
      return p[0] === i.source ? p.join("→") : null;
    };
    let dj = null;
    if (!neg) {
      const d = Object.fromEntries(V.map((v) => [v, Infinity])),
        prev = {},
        done = new Set();
      d[i.source] = 0;
      for (;;) {
        let u = null;
        for (const v of V)
          if (!done.has(v) && d[v] < Infinity && (u === null || d[v] < d[u])) u = v;
        if (u === null) break;
        done.add(u);
        for (const [a, b, w] of arcs)
          if (a === u && d[u] + w < d[b]) {
            d[b] = d[u] + w;
            prev[b] = u;
          }
      }
      dj = V.map((v) => ({ to: v, dist: d[v] === Infinity ? null : d[v], path: path(prev, v) }));
    }
    const bd = Object.fromEntries(V.map((v) => [v, Infinity])),
      bp = {};
    bd[i.source] = 0;
    for (let k = 0; k < V.length - 1; k++)
      for (const [a, b, w] of arcs)
        if (bd[a] + w < bd[b]) {
          bd[b] = bd[a] + w;
          bp[b] = a;
        }
    const negCycle = arcs.some(([a, b, w]) => bd[a] + w < bd[b]);
    const D = Object.fromEntries(
      V.map((a) => [a, Object.fromEntries(V.map((b) => [b, a === b ? 0 : Infinity]))]),
    );
    for (const [a, b, w] of arcs) D[a][b] = Math.min(D[a][b], w);
    for (const k of V)
      for (const a of V)
        for (const b of V) if (D[a][k] + D[k][b] < D[a][b]) D[a][b] = D[a][k] + D[k][b];
    let mst = null;
    if (!dir) {
      const par = Object.fromEntries(V.map((v) => [v, v])),
        find = (x) => (par[x] === x ? x : (par[x] = find(par[x]))),
        kept = [];
      for (const e of [...E].sort((a, b) => a[2] - b[2] || a[0].localeCompare(b[0]))) {
        const ra = find(e[0]),
          rb = find(e[1]);
        if (ra !== rb) {
          par[ra] = rb;
          kept.push(e);
        }
      }
      const inT = new Set([V[0]]);
      let prim = 0;
      while (inT.size < V.length) {
        let best = null;
        for (const [a, b, w] of E)
          if (inT.has(a) !== inT.has(b) && (!best || w < best[2])) best = [a, b, w];
        if (!best) break;
        inT.add(inT.has(best[0]) ? best[1] : best[0]);
        prim += best[2];
      }
      const tot = kept.reduce((s, e) => s + e[2], 0);
      mst = {
        connected: kept.length === V.length - 1,
        kruskalEdges: kept.map((e) => e.join("-")),
        kruskalTotal: tot,
        primTotal: inT.size === V.length ? prim : null,
        agree: inT.size === V.length && prim === tot,
      };
    }
    return {
      vertices: V,
      dijkstra:
        dj ||
        "skipped: negative edge weights (Dijkstra gives wrong answers with them; use Bellman-Ford)",
      bellmanFord: negCycle
        ? {
            negativeCycleReachable: true,
            note: "no shortest path exists: a cycle can be repeated to lower the cost forever",
          }
        : {
            negativeCycleReachable: false,
            distances: V.map((v) => ({
              to: v,
              dist: bd[v] === Infinity ? null : bd[v],
              path: path(bp, v),
            })),
          },
      floydWarshall: Object.fromEntries(
        V.map((a) => [
          a,
          Object.fromEntries(V.map((b) => [b, D[a][b] === Infinity ? null : D[a][b]])),
        ]),
      ),
      mst: mst || "MST is defined for undirected graphs: set directed = no",
      complexity: {
        dijkstra: "O(V^2) here, O(E log V) with a heap",
        bellmanFord: "O(VE)",
        floydWarshall: "O(V^3)",
        kruskal: "O(E log E)",
      },
    };
  },
});
