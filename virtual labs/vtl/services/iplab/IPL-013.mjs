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
const mt = (spec, ip) =>
  spec === "any" || (spec.includes("/") ? inNet(ip, parseCidr(spec)) : ip === ip2n(spec));
const cov = (a, b) =>
  a === "any" ||
  (b !== "any" &&
    (a.includes("/")
      ? parseCidr(a).len <= (b.includes("/") ? parseCidr(b).len : 32) &&
        inNet(b.includes("/") ? parseCidr(b).net : ip2n(b), parseCidr(a))
      : !b.includes("/") && ip2n(a) === ip2n(b)));
export default svc({
  id: "IPL-013",
  lab: "IPLAB",
  title: "Firewall / ACL rule evaluator",
  summary:
    "Evaluates packets against an ordered ACL (first match wins, implicit deny) and detects shadowed rules and over-permissive any-any permits.",
  fields: [
    f("rules", "json", [
      { action: "permit", proto: "tcp", src: "10.1.0.0/16", dst: "192.168.5.10", dport: 443 },
      { action: "deny", proto: "tcp", src: "10.1.5.0/24", dst: "192.168.5.10", dport: 443 },
      { action: "permit", proto: "udp", src: "any", dst: "192.168.5.53", dport: 53 },
      { action: "permit", proto: "ip", src: "any", dst: "any" },
    ]),
    f("packets", "json", [
      { proto: "tcp", src: "10.1.5.7", dst: "192.168.5.10", dport: 443 },
      { proto: "tcp", src: "10.1.9.7", dst: "192.168.5.10", dport: 22 },
      { proto: "udp", src: "8.8.8.8", dst: "192.168.5.53", dport: 53 },
    ]),
  ],
  run(i) {
    const pm = (r, p) =>
      (r.proto === "ip" || r.proto === p.proto) &&
      mt(r.src, ip2n(p.src)) &&
      mt(r.dst, ip2n(p.dst)) &&
      (r.dport === undefined || r.dport === p.dport);
    const results = i.packets.map((p) => {
      const k = i.rules.findIndex((r) => pm(r, p));
      return {
        packet: p,
        decision: k < 0 ? "deny" : i.rules[k].action,
        matchedRule: k < 0 ? "implicit deny" : k + 1,
      };
    });
    const warnings = [];
    i.rules.forEach((r, k) => {
      for (let j = 0; j < k; j++) {
        const e = i.rules[j];
        if (
          (e.proto === "ip" || e.proto === r.proto) &&
          cov(e.src, r.src) &&
          cov(e.dst, r.dst) &&
          (e.dport === undefined || e.dport === r.dport)
        ) {
          warnings.push({
            rule: k + 1,
            issue: `shadowed by rule ${j + 1}${e.action !== r.action ? " (conflicting action - never takes effect)" : " (redundant)"}`,
          });
          break;
        }
      }
      if (r.action === "permit" && r.proto === "ip" && r.src === "any" && r.dst === "any")
        warnings.push({ rule: k + 1, issue: "permit ip any any defeats the default-deny posture" });
    });
    return { results, warnings };
  },
});
