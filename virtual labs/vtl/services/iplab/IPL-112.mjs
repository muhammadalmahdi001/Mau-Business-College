import { svc, f } from "../../core/define.mjs";
import { need, parseCidr, cidrStr, n2ip, ip2n } from "../../core/util.mjs";
// IPAM audit: overlaps, duplicate static IPs, gateway sanity, utilisation, and free blocks left inside a parent supernet.
const freeBlocks = (parent, used) => {
  const out = [];
  const rec = (net, len) => {
    const c = parseCidr(`${n2ip(net)}/${len}`);
    const hit = used.filter((u) => !(u.bcast < c.net || u.net > c.bcast));
    if (!hit.length) {
      out.push(cidrStr(c));
      return;
    }
    if (hit.some((u) => u.net <= c.net && u.bcast >= c.bcast)) return;
    if (len >= 32) return;
    rec(net, len + 1);
    rec(net + 2 ** (32 - len - 1), len + 1);
  };
  rec(parent.net, parent.len);
  return out;
};
export default svc({
  id: "IPL-112",
  lab: "IPLAB",
  title: "IPAM audit: overlaps, duplicate addresses, gateways, utilisation & free space",
  summary:
    "Audits an address plan: finds overlapping or identical subnets, duplicate static IPs, gateways outside their subnet, per-subnet utilisation, and lists the free CIDR blocks left in the parent supernet.",
  fields: [
    f("parent", "text", "10.20.0.0/16"),
    f("subnets", "json", [
      { name: "Admin", cidr: "10.20.0.0/24", vlan: 10, gateway: "10.20.0.1" },
      { name: "Labs", cidr: "10.20.1.0/24", vlan: 20, gateway: "10.20.1.1" },
      { name: "Labs-2", cidr: "10.20.1.128/25", vlan: 21, gateway: "10.20.2.1" },
      { name: "Servers", cidr: "10.20.4.0/22", vlan: 30, gateway: "10.20.4.1" },
    ]),
    f("staticIps", "json", [
      { host: "SRV-A", ip: "10.20.4.10" },
      { host: "SRV-B", ip: "10.20.4.10" },
      { host: "PRN-1", ip: "10.20.0.50" },
      { host: "OLD-1", ip: "10.99.0.4" },
    ]),
  ],
  run(i) {
    const P = parseCidr(i.parent),
      S = i.subnets.map((s) => ({ ...s, c: parseCidr(s.cidr) })),
      issues = [];
    for (const s of S) {
      if (s.c.net !== s.c.ip)
        issues.push({
          severity: "ERROR",
          item: s.name,
          problem: `host bits set: network is ${n2ip(s.c.net)}/${s.c.len}`,
        });
      if (s.c.net < P.net || s.c.bcast > P.bcast)
        issues.push({ severity: "ERROR", item: s.name, problem: `outside parent ${i.parent}` });
      if (s.gateway) {
        const g = ip2n(s.gateway);
        if (g < s.c.net || g > s.c.bcast)
          issues.push({
            severity: "ERROR",
            item: s.name,
            problem: `gateway ${s.gateway} is outside ${s.cidr}`,
          });
        else if (g === s.c.net || g === s.c.bcast)
          issues.push({
            severity: "ERROR",
            item: s.name,
            problem: "gateway equals network/broadcast address",
          });
      }
    }
    for (let a = 0; a < S.length; a++)
      for (let b = a + 1; b < S.length; b++)
        if (!(S[a].c.bcast < S[b].c.net || S[a].c.net > S[b].c.bcast))
          issues.push({
            severity: "ERROR",
            item: `${S[a].name} / ${S[b].name}`,
            problem: `overlap: ${S[a].cidr} and ${S[b].cidr}${S[a].c.len === S[b].c.len && S[a].c.net === S[b].c.net ? " are identical" : " intersect"}`,
          });
    const seen = {};
    for (const h of i.staticIps) {
      const n = ip2n(h.ip);
      if (seen[n])
        issues.push({
          severity: "ERROR",
          item: h.host,
          problem: `duplicate IP ${h.ip} (also ${seen[n]})`,
        });
      seen[n] = h.host;
      if (!S.some((s) => n >= s.c.net && n <= s.c.bcast))
        issues.push({
          severity: "WARN",
          item: h.host,
          problem: `${h.ip} belongs to no defined subnet`,
        });
    }
    const util = S.map((s) => {
        const hosts = s.c.len >= 31 ? s.c.size : s.c.size - 2,
          used = i.staticIps.filter((h) => {
            const n = ip2n(h.ip);
            return n >= s.c.net && n <= s.c.bcast;
          }).length;
        return {
          subnet: s.name,
          cidr: s.cidr,
          usableHosts: hosts,
          staticUsed: used,
          utilisationPct: Math.round((used / hosts) * 10000) / 100,
        };
      }),
      free = freeBlocks(
        P,
        S.map((s) => s.c),
      );
    return {
      issues,
      errors: issues.filter((x) => x.severity === "ERROR").length,
      utilisation: util,
      freeBlocks: free,
      freeAddresses: free.reduce((t, c) => t + parseCidr(c).size, 0),
      parentSize: P.size,
      verdict: issues.some((x) => x.severity === "ERROR")
        ? "FAIL: plan has addressing errors"
        : "PASS",
    };
  },
});
