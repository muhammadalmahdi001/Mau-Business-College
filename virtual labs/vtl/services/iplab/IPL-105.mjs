import { svc, f } from "../../core/define.mjs";
import { need, round, sha, rng } from "../../core/util.mjs";
import { barChart } from "../../core/svg.mjs";
// ECMP / LAG hashing: how flows spread across member links under different hash inputs, incl. elephant-flow imbalance.
const KEYS = {
  "src-ip": (x) => x.src,
  "src-dst-ip": (x) => x.src + x.dst,
  "five-tuple": (x) => [x.src, x.dst, x.sport, x.dport, x.proto].join("|"),
};
export default svc({
  id: "IPL-105",
  lab: "IPLAB",
  title: "ECMP / link-aggregation hash distribution simulator",
  summary:
    "Maps a seeded flow mix onto N member links using the selected hash fields; reports per-link load, utilisation, Jain fairness index and the damage done by a single elephant flow.",
  fields: [
    f("links", "number", 4),
    f("linkMbps", "number", 1000),
    f("hashFields", "text", "five-tuple", "", Object.keys(KEYS)),
    f("flowCount", "number", 400),
    f("seed", "text", "lab-2"),
    f("elephantMbps", "number", 600, "one large flow (0 = none)"),
  ],
  run(i) {
    need(i.links >= 2 && i.links <= 16, "links 2-16");
    need(KEYS[i.hashFields], "unknown hashFields");
    need(i.flowCount >= 1 && i.flowCount <= 20000, "flowCount 1-20000");
    const r = rng(i.seed),
      hosts = Array.from({ length: 12 }, (_, k) => `10.0.0.${k + 1}`),
      srv = ["10.9.9.10", "10.9.9.11"];
    const flows = Array.from({ length: i.flowCount }, () => ({
      src: r.pick(hosts),
      dst: r.pick(srv),
      sport: r.int(1024, 65535),
      dport: r.pick([80, 443, 8080]),
      proto: "tcp",
      mbps: round(0.2 + r() * 1.8, 2),
    }));
    if (i.elephantMbps > 0) flows[0] = { ...flows[0], mbps: i.elephantMbps, elephant: true };
    const load = Array(i.links).fill(0),
      cnt = Array(i.links).fill(0);
    let eleLink = null;
    for (const x of flows) {
      const l = parseInt(sha(KEYS[i.hashFields](x)).slice(0, 8), 16) % i.links;
      load[l] += x.mbps;
      cnt[l]++;
      if (x.elephant) eleLink = l;
    }
    const tot = load.reduce((a, b) => a + b, 0),
      jain = tot ** 2 / (i.links * load.reduce((a, b) => a + b * b, 0)),
      util = load.map((x) => round((x / i.linkMbps) * 100, 1));
    return {
      perLink: load.map((x, k) => ({
        link: k,
        flows: cnt[k],
        loadMbps: round(x, 1),
        utilisationPct: util[k],
        overloaded: util[k] > 100,
      })),
      totalMbps: round(tot, 1),
      idealPerLinkMbps: round(tot / i.links, 1),
      jainFairness: round(jain, 4),
      maxUtilPct: Math.max(...util),
      elephantOnLink: eleLink,
      diagnosis:
        Math.max(...util) > 100
          ? "Congestion on at least one member while others have headroom: hashing cannot split a single flow. Use more hash fields, per-flow rebalancing or faster members."
          : jain > 0.95
            ? "Well balanced."
            : "Noticeable imbalance from hash polarisation / flow size skew.",
      svg: barChart({
        title: "Utilisation % per member link",
        labels: load.map((_, k) => `L${k}`),
        series: [{ name: "util%", values: util }],
      }),
    };
  },
});
