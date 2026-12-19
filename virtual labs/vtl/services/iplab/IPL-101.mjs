import { svc, f } from "../../core/define.mjs";
import { need, round, VErr } from "../../core/util.mjs";
import { adjOf, dijkstra, pathTo } from "../../core/lib/graph.mjs";
import { graphSvg } from "../../core/svg.mjs";
// OSPF-style SPF: cost = referenceBandwidth / interfaceBandwidth (min 1), equal-cost multipath, and link-failure re-convergence diff.
const spf = (links, root, ref) => {
  const edges = links.map((l) => ({
    a: l.a,
    b: l.b,
    w: l.cost ?? Math.max(1, Math.floor(ref / l.bwMbps)),
  }));
  const A = adjOf(edges),
    { dist, prev } = dijkstra(A, root),
    memo = new Map();
  const first = (d) => {
    if (d === root) return new Set();
    if (memo.has(d)) return memo.get(d);
    const s = new Set();
    for (const p of prev.get(d) || [])
      if (p === root) s.add(d);
      else first(p).forEach((x) => s.add(x));
    memo.set(d, s);
    return s;
  };
  const table = [...A.keys()]
    .filter((k) => k !== root)
    .sort()
    .map((d) => ({
      destination: d,
      cost: dist.get(d) === Infinity ? null : dist.get(d),
      nextHops: [...first(d)].sort(),
      ecmp: first(d).size > 1,
      path: dist.get(d) === Infinity ? null : pathTo(prev, root, d)?.join(" > "),
    }));
  return { table, edges };
};
export default svc({
  id: "IPL-101",
  lab: "IPLAB",
  title: "OSPF shortest-path-first route computation with link-failure re-convergence",
  summary:
    "Builds the SPF tree from link costs (or reference-bandwidth/interface-bandwidth), shows equal-cost multipath next hops, then fails a chosen link and reports exactly which routes changed.",
  fields: [
    f("root", "text", "R1"),
    f("referenceBandwidthMbps", "number", 100000, "auto-cost reference bandwidth (Mbps)"),
    f("links", "json", [
      { a: "R1", b: "R2", bwMbps: 1000 },
      { a: "R1", b: "R3", bwMbps: 1000 },
      { a: "R2", b: "R4", bwMbps: 1000 },
      { a: "R3", b: "R4", bwMbps: 1000 },
      { a: "R4", b: "R5", bwMbps: 100 },
      { a: "R2", b: "R5", cost: 250 },
    ]),
    f("failLink", "text", "R2-R4", "link to fail, e.g. R2-R4 (blank = none)"),
  ],
  run(i) {
    need(Array.isArray(i.links) && i.links.length, "links must be a non-empty array");
    for (const l of i.links)
      need(l.cost !== undefined || l.bwMbps > 0, `link ${l.a}-${l.b} needs cost or bwMbps`);
    const base = spf(i.links, i.root, i.referenceBandwidthMbps),
      out = {
        costs: base.edges.map((e) => ({ link: `${e.a}-${e.b}`, cost: e.w })),
        routingTable: base.table,
        svg: graphSvg({
          title: `SPF from ${i.root}`,
          nodes: [...new Set(i.links.flatMap((l) => [l.a, l.b]))],
          edges: base.edges,
          highlight: base.table
            .filter((r) => r.path)
            .flatMap((r) => {
              const p = r.path.split(" > ");
              return p.slice(1).map((x, k) => [p[k], x]);
            }),
        }),
      };
    if (i.failLink) {
      const [x, y] = i.failLink.split("-"),
        rest = i.links.filter((l) => !((l.a === x && l.b === y) || (l.a === y && l.b === x)));
      need(rest.length < i.links.length, `link ${i.failLink} does not exist`);
      const after = spf(rest, i.root, i.referenceBandwidthMbps),
        B = Object.fromEntries(base.table.map((r) => [r.destination, r]));
      out.afterFailure = {
        failed: i.failLink,
        routingTable: after.table,
        changed: after.table
          .filter(
            (r) =>
              !B[r.destination] ||
              B[r.destination].cost !== r.cost ||
              B[r.destination].nextHops.join() !== r.nextHops.join(),
          )
          .map((r) => ({
            destination: r.destination,
            costBefore: B[r.destination]?.cost,
            costAfter: r.cost,
            nextHopsBefore: B[r.destination]?.nextHops,
            nextHopsAfter: r.nextHops,
          })),
        unreachable: after.table.filter((r) => r.cost === null).map((r) => r.destination),
      };
    }
    return out;
  },
});
