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
  id: "IPL-007",
  lab: "IPLAB",
  title: "Route selection exercise engine",
  summary:
    "Selects the forwarding route for a destination: longest prefix match, then lowest administrative distance, then lowest metric; explains every elimination.",
  fields: [
    f("dest", "text", "10.1.2.77"),
    f("routes", "json", [
      { prefix: "10.0.0.0/8", via: "192.168.1.1", proto: "static", ad: 1, metric: 0 },
      { prefix: "10.1.0.0/16", via: "192.168.1.2", proto: "ospf", ad: 110, metric: 20 },
      { prefix: "10.1.2.0/24", via: "192.168.1.3", proto: "rip", ad: 120, metric: 2 },
      { prefix: "10.1.2.0/24", via: "192.168.1.4", proto: "ospf", ad: 110, metric: 30 },
      { prefix: "0.0.0.0/0", via: "192.168.1.254", proto: "static", ad: 1, metric: 0 },
    ]),
  ],
  run(i) {
    const d = ip2n(i.dest);
    const m = i.routes.map((r) => ({ ...r, c: parseCidr(r.prefix) })).filter((r) => inNet(d, r.c));
    need(true, "");
    if (!m.length)
      return {
        selected: null,
        verdict: "No matching route: packet dropped (ICMP destination unreachable).",
        candidates: [],
      };
    const maxLen = Math.max(...m.map((r) => r.c.len)),
      lpm = m.filter((r) => r.c.len === maxLen),
      minAd = Math.min(...lpm.map((r) => r.ad ?? 0)),
      byAd = lpm.filter((r) => (r.ad ?? 0) === minAd),
      minM = Math.min(...byAd.map((r) => r.metric ?? 0)),
      best = byAd.filter((r) => (r.metric ?? 0) === minM);
    const strip = ({ c, ...r }) => r;
    const reasons = m.map((r) => ({
      route: strip(r),
      outcome:
        r.c.len < maxLen
          ? `eliminated: shorter prefix /${r.c.len} < /${maxLen}`
          : (r.ad ?? 0) > minAd
            ? `eliminated: AD ${r.ad} > ${minAd}`
            : (r.metric ?? 0) > minM
              ? `eliminated: metric ${r.metric} > ${minM}`
              : "selected",
    }));
    return {
      selected: best.map(strip),
      ecmp: best.length > 1,
      verdict:
        best.length > 1
          ? `Equal-cost multipath over ${best.length} routes`
          : `Forward via ${best[0].via} (${best[0].proto})`,
      decisionOrder: ["longest prefix", "lowest administrative distance", "lowest metric"],
      candidates: reasons,
    };
  },
});
