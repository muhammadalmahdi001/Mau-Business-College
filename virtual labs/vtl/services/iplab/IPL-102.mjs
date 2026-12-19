import { svc, f } from "../../core/define.mjs";
import { need, VErr } from "../../core/util.mjs";
import { adjOf, dijkstra } from "../../core/lib/graph.mjs";
// 802.1D-style spanning tree: root election (priority, MAC), root ports (lowest root path cost, tie-break lowest sender bridge ID), designated ports per segment, blocked ports.
export default svc({
  id: "IPL-102",
  lab: "IPLAB",
  title: "Spanning Tree root election & port-role calculator",
  summary:
    "Elects the root bridge by (priority, MAC), then derives root, designated and blocking ports for every link using path cost and the standard tie-breakers, and checks the result is loop-free.",
  fields: [
    f("switches", "json", [
      { id: "SW1", priority: 32768, mac: "00:00:00:00:00:0a" },
      { id: "SW2", priority: 32768, mac: "00:00:00:00:00:0b" },
      { id: "SW3", priority: 32768, mac: "00:00:00:00:00:0c" },
      { id: "SW4", priority: 4096, mac: "00:00:00:00:00:0d" },
    ]),
    f("links", "json", [
      { a: "SW1", b: "SW2", cost: 19 },
      { a: "SW2", b: "SW3", cost: 19 },
      { a: "SW1", b: "SW3", cost: 4 },
      { a: "SW3", b: "SW4", cost: 19 },
      { a: "SW1", b: "SW4", cost: 19 },
    ]),
  ],
  run(i) {
    need(Array.isArray(i.switches) && i.switches.length >= 2, "need at least 2 switches");
    const bid = Object.fromEntries(
        i.switches.map((s) => {
          need(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(s.mac), `bad MAC for ${s.id}`);
          need(
            Number.isInteger(s.priority) &&
              s.priority % 4096 === 0 &&
              s.priority >= 0 &&
              s.priority <= 61440,
            `${s.id}: priority must be a multiple of 4096 (0-61440)`,
          );
          return [s.id, [s.priority, s.mac.toLowerCase()]];
        }),
      ),
      cmp = (a, b) =>
        bid[a][0] - bid[b][0] || (bid[a][1] < bid[b][1] ? -1 : bid[a][1] > bid[b][1] ? 1 : 0),
      ids = i.switches.map((s) => s.id).sort(cmp),
      root = ids[0];
    const L = i.links.map((l, k) => {
        need(bid[l.a] && bid[l.b], `link ${k + 1} references an unknown switch`);
        need(l.cost > 0, `link ${k + 1}: cost must be positive`);
        return { ...l, k, w: l.cost };
      }),
      A = adjOf(L),
      { dist } = dijkstra(A, root);
    need(
      [...dist.values()].every(Number.isFinite),
      "Topology is not connected: some switches cannot reach the root",
    );
    const rootPort = {};
    for (const s of ids.slice(1)) {
      const c = L.filter((l) => l.a === s || l.b === s)
        .map((l) => {
          const n = l.a === s ? l.b : l.a;
          return { l, n, total: dist.get(n) + l.cost };
        })
        .sort((x, y) => x.total - y.total || cmp(x.n, y.n) || x.l.k - y.l.k)[0];
      rootPort[s] = { link: c.l.k, total: c.total, via: c.n };
    }
    const ports = [];
    for (const l of L)
      for (const [me, peer] of [
        [l.a, l.b],
        [l.b, l.a],
      ]) {
        const isRoot = rootPort[me]?.link === l.k,
          desigMe =
            !isRoot &&
            (dist.get(me) < dist.get(peer) ||
              (dist.get(me) === dist.get(peer) && cmp(me, peer) < 0));
        const role = isRoot
          ? "root"
          : rootPort[peer]?.link === l.k
            ? "designated"
            : desigMe
              ? "designated"
              : "blocking";
        ports.push({
          switch: me,
          link: `${l.a}-${l.b}`,
          role,
          state: role === "blocking" ? "BLOCKING" : "FORWARDING",
        });
      }
    const fwd = L.filter(
        (l) =>
          ports.filter((p) => p.link === `${l.a}-${l.b}` && p.state === "FORWARDING").length === 2,
      ),
      blocked = L.filter((l) => !fwd.includes(l)).map((l) => `${l.a}-${l.b}`);
    return {
      rootBridge: root,
      rootBridgeId: `${bid[root][0]}.${bid[root][1]}`,
      rootPathCost: Object.fromEntries([...dist].map(([k, v]) => [k, v])),
      ports: ports.sort((a, b) => a.switch.localeCompare(b.switch) || a.link.localeCompare(b.link)),
      blockedLinks: blocked,
      loopFree: fwd.length === i.switches.length - 1,
      forwardingLinks: fwd.length,
      tip: "Set the intended core switch priority lowest (e.g. 4096) so the root is chosen by design, not by lowest MAC.",
    };
  },
});
