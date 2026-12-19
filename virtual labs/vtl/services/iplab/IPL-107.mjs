import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { barChart } from "../../core/svg.mjs";
// Egress queue scheduling on a congested link: strict priority vs deficit round robin. Discrete-event, per-packet.
const serve = (mode, pkts, classes, rate) => {
  const Q = Object.fromEntries(classes.map((c) => [c.name, []]));
  pkts.forEach((p) => Q[p.cls].push({ ...p }));
  let t = 0,
    left = pkts.length,
    guard = 0;
  const done = [],
    def = Object.fromEntries(classes.map((c) => [c.name, 0])),
    order = classes.map((c) => c.name),
    prio = [...classes].sort((a, b) => a.priority - b.priority).map((c) => c.name),
    W = Object.fromEntries(classes.map((c) => [c.name, c.weight || 1])),
    tx = (p) => (p.bytes * 8) / rate; // kbit = 1000 bit; bytes*8 bits / (rate*1000 bit/s) s = ms when divided by rate (kbps)
  const send = (p) => {
    t += tx(p);
    done.push({ ...p, delay: t - p.atMs });
    left--;
    Q[p.cls].shift();
  };
  while (left && guard++ < 1e6) {
    const ready = (c) => Q[c].length && Q[c][0].atMs <= t;
    if (!order.some(ready)) {
      t = Math.min(...order.filter((c) => Q[c].length).map((c) => Q[c][0].atMs));
      continue;
    }
    if (mode === "priority") send(Q[prio.find(ready)][0]);
    else
      for (const c of order) {
        if (!ready(c)) {
          def[c] = 0;
          continue;
        }
        def[c] += W[c] * 1500;
        while (ready(c) && Q[c][0].bytes <= def[c]) {
          def[c] -= Q[c][0].bytes;
          send(Q[c][0]);
        }
        if (!Q[c].length) def[c] = 0;
      }
  }
  const per = classes.map((c) => {
    const d = done.filter((x) => x.cls === c.name).map((x) => x.delay);
    return {
      class: c.name,
      packets: d.length,
      avgDelayMs: d.length ? round(d.reduce((a, b) => a + b, 0) / d.length, 2) : 0,
      maxDelayMs: d.length ? round(Math.max(...d), 2) : 0,
    };
  });
  return { per, finishMs: round(t, 2) };
};
export default svc({
  id: "IPL-107",
  lab: "IPLAB",
  title: "QoS queue scheduling: strict priority vs weighted deficit round robin",
  summary:
    "Replays a packet trace through a congested egress link under both schedulers and reports per-class delay, showing voice protection under priority queueing and the starvation risk it creates for bulk traffic.",
  fields: [
    f("linkKbps", "number", 2000),
    f("classes", "json", [
      { name: "voice", priority: 1, weight: 2 },
      { name: "business", priority: 2, weight: 3 },
      { name: "bulk", priority: 3, weight: 1 },
    ]),
    f("trace", "json", {
      voice: { count: 40, bytes: 200, everyMs: 20 },
      business: { count: 60, bytes: 1000, everyMs: 12 },
      bulk: { count: 80, bytes: 1500, everyMs: 6 },
    }),
  ],
  run(i) {
    need(i.linkKbps > 0, "linkKbps must be positive");
    const cl = i.classes;
    need(Array.isArray(cl) && cl.length >= 2, "need >= 2 classes");
    const pk = [];
    for (const c of cl) {
      const g = i.trace[c.name];
      need(
        g && g.count > 0 && g.count <= 2000 && g.bytes > 0 && g.everyMs > 0,
        `trace for class ${c.name} invalid`,
      );
      for (let k = 0; k < g.count; k++)
        pk.push({ cls: c.name, bytes: g.bytes, atMs: k * g.everyMs });
    }
    pk.sort((a, b) => a.atMs - b.atMs);
    const offered = cl
        .map((c) => {
          const g = i.trace[c.name];
          return (g.bytes * 8) / g.everyMs;
        })
        .reduce((a, b) => a + b, 0),
      P = serve("priority", pk, cl, i.linkKbps),
      D = serve("drr", pk, cl, i.linkKbps);
    return {
      offeredKbps: round(offered, 1),
      linkKbps: i.linkKbps,
      congested: offered > i.linkKbps,
      strictPriority: P,
      deficitRoundRobin: D,
      comparison: cl.map((c) => ({
        class: c.name,
        maxDelayPriorityMs: P.per.find((x) => x.class === c.name).maxDelayMs,
        maxDelayDrrMs: D.per.find((x) => x.class === c.name).maxDelayMs,
      })),
      guidance:
        "Voice needs < ~150 ms one-way delay: put it in a strictly policed priority queue; give bulk a guaranteed minimum (DRR/WFQ share) so it cannot be starved.",
      svg: barChart({
        title: "Max delay (ms) per class",
        labels: cl.map((c) => c.name),
        series: [
          { name: "priority", values: P.per.map((x) => x.maxDelayMs) },
          { name: "DRR", values: D.per.map((x) => x.maxDelayMs) },
        ],
      }),
    };
  },
});
