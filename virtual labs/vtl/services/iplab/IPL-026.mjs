import { svc, f } from "../../core/define.mjs";
import {
  need,
  ip2n,
  n2ip,
  maskOf,
  maskLen,
  parseCidr,
  inNet,
  cidrStr,
  round,
  sum,
  rng,
  sha,
  VErr,
} from "../../core/util.mjs";
export default svc({
  id: "IPL-026",
  lab: "IPLAB",
  title: "Ping / traceroute diagnostic simulator",
  summary:
    "Runs ping and traceroute over a student-supplied topology (latency, loss, link state); on failure pinpoints the boundary of reachability and returns an SVG map.",
  fields: [
    f("nodes", "json", ["PC1", "SW1", "R1", "R2", "SRV"]),
    f("links", "json", [
      { a: "PC1", b: "SW1", ms: 0.4 },
      { a: "SW1", b: "R1", ms: 0.6 },
      { a: "R1", b: "R2", ms: 8, up: false },
      { a: "R1", b: "SRV", ms: 25, loss: 10 },
      { a: "R2", b: "SRV", ms: 3 },
    ]),
    f("src", "text", "PC1"),
    f("dst", "text", "SRV"),
    f("count", "number", 5),
    f("seed", "text", "lab1"),
  ],
  run(i) {
    const N = i.nodes;
    need(N.includes(i.src) && N.includes(i.dst), "src/dst must be in nodes");
    const up = i.links.filter((l) => l.up !== false),
      adj = (n, L) =>
        L.filter((l) => l.a === n || l.b === n).map((l) => ({ to: l.a === n ? l.b : l.a, l }));
    const dist = { [i.src]: 0 },
      prev = {},
      Q = new Set(N);
    while (Q.size) {
      let u = null;
      for (const n of Q) if (dist[n] !== undefined && (u === null || dist[n] < dist[u])) u = n;
      if (u === null) break;
      Q.delete(u);
      for (const { to, l } of adj(u, up)) {
        const d = dist[u] + (l.ms ?? 1);
        if (dist[to] === undefined || d < dist[to]) {
          dist[to] = d;
          prev[to] = { from: u, l };
        }
      }
    }
    const reach = new Set(Object.keys(dist)),
      pos = Object.fromEntries(
        N.map((n, k) => [
          n,
          [
            60 + 90 * Math.cos((2 * Math.PI * k) / N.length - Math.PI / 2) + 100,
            60 + 90 * Math.sin((2 * Math.PI * k) / N.length - Math.PI / 2) + 30,
          ],
        ]),
      );
    const path = [];
    if (reach.has(i.dst)) for (let n = i.dst; n; n = prev[n]?.from) path.unshift(n);
    const svg = `<svg viewBox="0 0 320 220" xmlns="http://www.w3.org/2000/svg" font-family="sans-serif" font-size="11">${i.links.map((l) => `<line x1="${pos[l.a][0]}" y1="${pos[l.a][1]}" x2="${pos[l.b][0]}" y2="${pos[l.b][1]}" stroke="${l.up === false ? "#d33" : path.includes(l.a) && path.includes(l.b) && Math.abs(path.indexOf(l.a) - path.indexOf(l.b)) === 1 ? "#2a7" : "#888"}" stroke-width="2" ${l.up === false ? 'stroke-dasharray="4"' : ""}/>`).join("")}${N.map((n) => `<circle cx="${pos[n][0]}" cy="${pos[n][1]}" r="14" fill="${n === i.src ? "#47a" : n === i.dst ? "#a74" : "#ccd"}"/><text x="${pos[n][0]}" y="${pos[n][1] + 28}" text-anchor="middle" fill="currentColor">${n}</text>`).join("")}</svg>`;
    if (!reach.has(i.dst)) {
      const edge = i.links.filter((l) => l.up === false && reach.has(l.a) !== reach.has(l.b));
      return {
        reachable: false,
        ping: "Request timed out / Destination host unreachable",
        lastReachableNodes: [...reach],
        suspectDownLinks: edge.map((l) => `${l.a} — ${l.b}`),
        advice: edge.length
          ? "Reachability stops at the down link(s) listed. Check interface status/cable."
          : "No path in the topology: add or repair a link.",
        svg,
      };
    }
    const r = rng(i.seed),
      hops = path.slice(1).map((n, k) => {
        const l = prev[n].l;
        return {
          ttl: k + 1,
          node: n,
          rttMs: round(path.slice(1, k + 2).reduce((s, x) => s + (prev[x].l.ms ?? 1), 0) * 2, 1),
          linkLossPct: l.loss || 0,
        };
      });
    const loss = 1 - path.slice(1).reduce((p, x) => p * (1 - (prev[x].l.loss || 0) / 100), 1),
      base = hops.at(-1).rttMs,
      rtts = [];
    let lost = 0;
    for (let k = 0; k < i.count; k++) {
      if (r() < loss) {
        lost++;
        rtts.push(null);
      } else rtts.push(round(base * (1 + r() * 0.25), 2));
    }
    const got = rtts.filter((x) => x !== null);
    return {
      reachable: true,
      path,
      traceroute: hops,
      ping: {
        sent: i.count,
        received: got.length,
        lossPct: round((lost / i.count) * 100, 0),
        rttMs: got.length
          ? { min: Math.min(...got), avg: round(sum(got) / got.length, 2), max: Math.max(...got) }
          : null,
        samples: rtts,
        theoreticalLossPct: round(loss * 100, 1),
      },
      svg,
    };
  },
});
