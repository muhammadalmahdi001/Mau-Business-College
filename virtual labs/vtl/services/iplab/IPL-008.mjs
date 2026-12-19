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
const lookup = (r, d) => {
  let best = null;
  for (const rt of r.routes || []) {
    const c = parseCidr(rt.prefix);
    if (inNet(d, c) && (!best || c.len > best.c.len)) best = { ...rt, c };
  }
  return best;
};
export function trace(routers, src, dest, max = 30) {
  const d = ip2n(dest),
    owner = (ip) =>
      Object.keys(routers).find((n) =>
        Object.values(routers[n].interfaces).some((x) => ip2n(x.split("/")[0]) === ip),
      );
  const path = [],
    seen = new Set();
  let cur = src;
  for (let hop = 0; hop < max; hop++) {
    const r = routers[cur];
    need(r, `Unknown router ${cur}`);
    path.push(cur);
    if (seen.has(cur)) return { reached: false, path, verdict: `Routing loop detected at ${cur}` };
    seen.add(cur);
    const direct = Object.entries(r.interfaces).find(([, a]) => inNet(d, parseCidr(a)));
    if (direct) {
      const [ifn, a] = direct;
      if (ip2n(a.split("/")[0]) === d)
        return {
          reached: true,
          path,
          verdict: `Delivered: ${dest} is ${cur}'s own interface ${ifn}`,
          lastHop: cur,
        };
      return {
        reached: true,
        path,
        verdict: `Delivered on connected network via ${cur} ${ifn} (ARP for ${dest})`,
        lastHop: cur,
      };
    }
    const rt = lookup(r, d);
    if (!rt)
      return {
        reached: false,
        path,
        verdict: `${cur} has no route to ${dest} (drop, ICMP unreachable)`,
      };
    const nh = ip2n(rt.nextHop);
    if (!Object.values(r.interfaces).some((a) => inNet(nh, parseCidr(a))))
      return {
        reached: false,
        path,
        verdict: `${cur}: next hop ${rt.nextHop} is not on any connected subnet (route unusable)`,
      };
    const nxt = owner(nh);
    if (!nxt)
      return {
        reached: false,
        path,
        verdict: `${cur}: next hop ${rt.nextHop} does not belong to any router (ARP fails)`,
      };
    cur = nxt;
  }
  return { reached: false, path, verdict: "TTL exceeded" };
}
export const defaultRouters = {
  R1: {
    interfaces: { Gi0: "192.168.1.1/24", Gi1: "10.0.12.1/30" },
    routes: [{ prefix: "0.0.0.0/0", nextHop: "10.0.12.2" }],
  },
  R2: {
    interfaces: { Gi0: "10.0.12.2/30", Gi1: "10.0.23.1/30" },
    routes: [
      { prefix: "192.168.1.0/24", nextHop: "10.0.12.1" },
      { prefix: "192.168.3.0/24", nextHop: "10.0.23.2" },
    ],
  },
  R3: {
    interfaces: { Gi0: "10.0.23.2/30", Gi1: "192.168.3.1/24" },
    routes: [{ prefix: "192.168.1.0/24", nextHop: "10.0.23.1" }],
  },
};
export default svc({
  id: "IPL-008",
  lab: "IPLAB",
  title: "Static routing verification (hop-by-hop)",
  summary:
    "Traces a packet across router configs using each router's own routing table; reports loops, missing routes, unusable next hops. Also verifies the return path.",
  fields: [
    f("routers", "json", defaultRouters),
    f("src", "text", "R1"),
    f("dest", "text", "192.168.3.1"),
    f("checkReturn", "number", 1, "1 = also trace return"),
  ],
  run(i) {
    const fwd = trace(i.routers, i.src, i.dest),
      out = { forward: fwd };
    if (i.checkReturn && fwd.reached && fwd.lastHop) {
      const back = Object.values(i.routers[fwd.lastHop].interfaces)
        .map((a) => a.split("/")[0])
        .find((a) => !inNet(ip2n(a), parseCidr(Object.values(i.routers[i.src].interfaces)[0])));
      const srcIf = Object.values(i.routers[i.src].interfaces)[0].split("/")[0];
      out.return = trace(i.routers, fwd.lastHop, srcIf);
      out.bidirectional = fwd.reached && out.return.reached;
    }
    return out;
  },
});
