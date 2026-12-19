// Graph algorithms shared by network, project-planning and matching services.
import { need } from "../util.mjs";
export const adjOf = (edges, directed = false) => {
  const A = new Map();
  const ens = (k) => {
    if (!A.has(k)) A.set(k, []);
    return A.get(k);
  };
  for (const e of edges) {
    need(e && e.a !== undefined && e.b !== undefined, "every edge needs a and b");
    const w = e.w ?? 1;
    need(
      Number.isFinite(+w) && +w >= 0,
      `edge ${e.a}-${e.b}: weight must be a non-negative number`,
    );
    ens(e.a).push({ to: e.b, w: +w, e });
    ens(e.b);
    if (!directed) ens(e.b).push({ to: e.a, w: +w, e });
  }
  return A;
};
export function dijkstra(A, src) {
  need(A.has(src), `unknown source node ${src}`);
  const dist = new Map([...A.keys()].map((k) => [k, Infinity])),
    prev = new Map(),
    done = new Set();
  dist.set(src, 0);
  for (;;) {
    let u = null,
      best = Infinity;
    for (const [k, d] of dist)
      if (!done.has(k) && d < best) {
        best = d;
        u = k;
      }
    if (u === null) break;
    done.add(u);
    for (const { to, w } of A.get(u))
      if (dist.get(u) + w < dist.get(to)) {
        dist.set(to, dist.get(u) + w);
        prev.set(to, [u]);
      } else if (
        dist.get(u) + w === dist.get(to) &&
        !(prev.get(to) || []).includes(u) &&
        to !== src
      )
        prev.set(to, [...(prev.get(to) || []), u]);
  }
  return { dist, prev };
}
export const pathTo = (prev, src, dst) => {
  const p = [dst];
  let c = dst;
  while (c !== src) {
    const q = prev.get(c);
    if (!q) return null;
    c = q[0];
    p.unshift(c);
  }
  return p;
};
export const components = (A) => {
  const seen = new Set(),
    out = [];
  for (const s of A.keys()) {
    if (seen.has(s)) continue;
    const comp = [],
      st = [s];
    seen.add(s);
    while (st.length) {
      const u = st.pop();
      comp.push(u);
      for (const { to } of A.get(u))
        if (!seen.has(to)) {
          seen.add(to);
          st.push(to);
        }
    }
    out.push(comp.sort());
  }
  return out;
};
export function articulation(A) {
  const disc = new Map(),
    low = new Map(),
    points = new Set(),
    bridges = [];
  let t = 0;
  const dfs = (u, parent) => {
    disc.set(u, ++t);
    low.set(u, t);
    let kids = 0,
      skippedParent = false;
    for (const { to } of A.get(u)) {
      if (to === parent && !skippedParent) {
        skippedParent = true;
        continue;
      }
      if (disc.has(to)) low.set(u, Math.min(low.get(u), disc.get(to)));
      else {
        kids++;
        dfs(to, u);
        low.set(u, Math.min(low.get(u), low.get(to)));
        if (low.get(to) > disc.get(u)) bridges.push([u, to].sort());
        if (parent !== null && low.get(to) >= disc.get(u)) points.add(u);
      }
    }
    if (parent === null && kids > 1) points.add(u);
  };
  for (const k of A.keys()) if (!disc.has(k)) dfs(k, null);
  return { points: [...points].sort(), bridges: bridges.sort() };
}
export function topo(nodes, edges) {
  const indeg = new Map(nodes.map((n) => [n, 0])),
    out = new Map(nodes.map((n) => [n, []]));
  for (const [a, b] of edges) {
    need(indeg.has(a) && indeg.has(b), `edge references unknown node: ${a} -> ${b}`);
    out.get(a).push(b);
    indeg.set(b, indeg.get(b) + 1);
  }
  const q = nodes.filter((n) => indeg.get(n) === 0).sort(),
    order = [];
  while (q.length) {
    const u = q.shift();
    order.push(u);
    for (const v of out.get(u).sort()) {
      indeg.set(v, indeg.get(v) - 1);
      if (indeg.get(v) === 0) q.push(v);
    }
  }
  return {
    order,
    cyclic: order.length !== nodes.length,
    stuck: nodes.filter((n) => !order.includes(n)),
  };
}
export const bfs = (A, s) => {
  const d = new Map([[s, 0]]),
    q = [s];
  while (q.length) {
    const u = q.shift();
    for (const { to } of A.get(u))
      if (!d.has(to)) {
        d.set(to, d.get(u) + 1);
        q.push(to);
      }
  }
  return d;
};
