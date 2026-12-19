import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { adjOf, dijkstra, pathTo, components, articulation, bfs } from "../../core/lib/graph.mjs";
import { graphSvg } from "../../core/svg.mjs";
// Backend of the drag-and-drop topology canvas (web/topology.html) - also a stand-alone resilience analyser.
const ROLE = {
  router: "core",
  switch: "access",
  firewall: "edge",
  server: "endpoint",
  pc: "endpoint",
  ap: "access",
  cloud: "external",
};
export default svc({
  id: "IPL-109",
  lab: "IPLAB",
  title: "Network topology analyser (canvas back-end): SPOF, bridges, diameter, paths",
  summary:
    "Analyses a drawn topology: connected components, single points of failure (articulation nodes), critical links (bridges), diameter, degree profile, redundancy verdict and the best path between two nodes. Used by the topology canvas.",
  fields: [
    f("nodes", "json", [
      { id: "FW1", type: "firewall" },
      { id: "CORE1", type: "router" },
      { id: "SW1", type: "switch" },
      { id: "SW2", type: "switch" },
      { id: "SRV1", type: "server" },
      { id: "PC1", type: "pc" },
      { id: "PC2", type: "pc" },
    ]),
    f("links", "json", [
      { a: "FW1", b: "CORE1", w: 1 },
      { a: "CORE1", b: "SW1", w: 1 },
      { a: "CORE1", b: "SW2", w: 1 },
      { a: "SW1", b: "SW2", w: 1 },
      { a: "SW1", b: "SRV1", w: 1 },
      { a: "SW1", b: "PC1", w: 1 },
      { a: "SW2", b: "PC2", w: 1 },
    ]),
    f("from", "text", "PC1"),
    f("to", "text", "FW1"),
  ],
  run(i) {
    need(Array.isArray(i.nodes) && i.nodes.length >= 2, "need at least 2 nodes");
    const ids = new Set(i.nodes.map((n) => n.id));
    need(ids.size === i.nodes.length, "duplicate node ids");
    for (const l of i.links)
      need(
        ids.has(l.a) && ids.has(l.b) && l.a !== l.b,
        `link ${l.a}-${l.b} references unknown node or loops to itself`,
      );
    const A = adjOf(i.links);
    for (const n of ids) if (!A.has(n)) A.set(n, []);
    const comps = components(A),
      ap = articulation(A),
      type = Object.fromEntries(i.nodes.map((n) => [n.id, n.type || "switch"])),
      deg = Object.fromEntries([...A].map(([k, v]) => [k, v.length])),
      notes = [];
    for (const n of ids) {
      if (deg[n] === 0) notes.push(`${n} is isolated`);
      if (["pc", "server"].includes(type[n]) && deg[n] > 2)
        notes.push(`${n} (${type[n]}) has ${deg[n]} links: endpoints normally have 1-2`);
      if (type[n] === "server" && deg[n] === 1)
        notes.push(`${n}: single-homed server (NIC/cable failure = outage)`);
    }
    let diameter = 0;
    for (const s of ids) diameter = Math.max(diameter, ...[...bfs(A, s).values()]);
    const spofs = ap.points.filter((p) => !["pc"].includes(type[p])),
      out = {
        components: comps.length,
        componentSets: comps,
        singlePointsOfFailure: spofs,
        criticalLinks: ap.bridges.map((b) => b.join("-")),
        diameterHops: diameter,
        degrees: deg,
        roles: Object.fromEntries([...ids].map((n) => [n, ROLE[type[n]] || "unknown"])),
        redundancy:
          comps.length > 1
            ? "DISCONNECTED"
            : spofs.length === 0 && ap.bridges.length === 0
              ? "RESILIENT (no single point of failure)"
              : "WEAK",
        notes,
      };
    if (i.from && i.to) {
      need(ids.has(i.from) && ids.has(i.to), "from/to must be nodes");
      const { dist, prev } = dijkstra(A, i.from),
        p = dist.get(i.to) === Infinity ? null : pathTo(prev, i.from, i.to);
      out.path = {
        from: i.from,
        to: i.to,
        reachable: !!p,
        cost: p ? dist.get(i.to) : null,
        hops: p ? p.length - 1 : null,
        route: p,
      };
    }
    out.svg = graphSvg({
      title: "Topology (red = critical links)",
      nodes: [...ids],
      edges: i.links,
      highlight: ap.bridges,
    });
    return out;
  },
});
