import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const comp = (k, bw, delay, load, rel) => {
  const B = Math.floor(1e7 / bw),
    D = delay / 10;
  let m = k[0] * B + (k[1] * B) / (256 - load) + k[2] * D;
  if (k[4]) m = (m * k[4]) / (rel + k[3]);
  return Math.floor(m * 256);
};
export default svc({
  id: "IPL-204",
  lab: "IPLAB",
  title: "EIGRP composite metric, feasible successors & unequal-cost load sharing",
  summary:
    "Computes the EIGRP classic metric from K-values, the minimum bandwidth and cumulative delay of each path, picks the successor (feasible distance), applies the feasibility condition (reported distance < feasible distance) to find feasible successors, and lists paths eligible for unequal-cost load sharing under a given variance.",
  fields: [
    f("k", "json", [1, 0, 1, 0, 0], "K1..K5"),
    f("variance", "number", 2),
    f("load", "number", 1),
    f("reliability", "number", 255),
    f("paths", "json", [
      {
        via: "R2",
        linkBwKbps: 100000,
        linkDelayUsec: 100,
        nbrMinBwKbps: 100000,
        nbrDelayUsec: 200,
      },
      { via: "R3", linkBwKbps: 100000, linkDelayUsec: 100, nbrMinBwKbps: 50000, nbrDelayUsec: 400 },
      {
        via: "R4",
        linkBwKbps: 10000,
        linkDelayUsec: 1000,
        nbrMinBwKbps: 100000,
        nbrDelayUsec: 100,
      },
      {
        via: "R5",
        linkBwKbps: 1544,
        linkDelayUsec: 20000,
        nbrMinBwKbps: 100000,
        nbrDelayUsec: 100,
      },
    ]),
  ],
  run(i) {
    need(
      Array.isArray(i.k) && i.k.length === 5 && i.k.every((x) => x >= 0),
      "k = five non-negative K values",
    );
    need(
      i.variance >= 1 && i.load >= 1 && i.load <= 255 && i.reliability >= 1 && i.reliability <= 255,
      "variance>=1, load/reliability 1-255",
    );
    need(Array.isArray(i.paths) && i.paths.length, "paths[]");
    const rows = i.paths.map((p) => {
      need(
        [p.linkBwKbps, p.nbrMinBwKbps].every((x) => x > 0) &&
          p.linkDelayUsec >= 0 &&
          p.nbrDelayUsec >= 0,
        `${p.via}: bandwidths must be > 0`,
      );
      const rd = comp(i.k, p.nbrMinBwKbps, p.nbrDelayUsec, i.load, i.reliability),
        bw = Math.min(p.linkBwKbps, p.nbrMinBwKbps),
        total = comp(i.k, bw, p.linkDelayUsec + p.nbrDelayUsec, i.load, i.reliability);
      return {
        via: p.via,
        minBwKbps: bw,
        totalDelayUsec: p.linkDelayUsec + p.nbrDelayUsec,
        metric: total,
        reportedDistance: rd,
      };
    });
    const fd = Math.min(...rows.map((r) => r.metric)),
      succ = rows.find((r) => r.metric === fd).via;
    for (const r of rows) {
      r.role =
        r.metric === fd
          ? "successor"
          : r.reportedDistance < fd
            ? "feasible successor"
            : "not feasible (RD >= FD: loop risk, kept only as a possible route)";
      r.unequalCostEligible =
        r.role !== "successor" && r.role.startsWith("feasible") && r.metric <= i.variance * fd;
      r.trafficShare = null;
    }
    const use = rows.filter((r) => r.role === "successor" || r.unequalCostEligible),
      inv = use.map((r) => 1 / r.metric),
      tot = inv.reduce((a, b) => a + b, 0);
    use.forEach((r, k) => (r.trafficShare = Math.round((inv[k] / tot) * 1000) / 10));
    return {
      feasibleDistance: fd,
      successor: succ,
      paths: rows,
      variance: i.variance,
      loadShared: use.map((r) => `${r.via} ${r.trafficShare}%`),
      formula:
        "metric = 256 x [K1*BW + K2*BW/(256-load) + K3*delay] with BW = 10^7/min kbps and delay in tens of microseconds",
      warning:
        i.k[1] || i.k[3] || i.k[4]
          ? "Non-default K-values must match on every neighbour or adjacencies will not form."
          : null,
    };
  },
});
