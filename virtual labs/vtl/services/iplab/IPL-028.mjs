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
  id: "IPL-028",
  lab: "IPLAB",
  title: "Protocol analysis of synthetic captures",
  summary:
    "Analyses a synthetic packet capture: protocol mix, conversations, top talkers, port-scan and SYN-flood heuristics, with evidence packet numbers.",
  fields: [
    f("packets", "json", [
      { t: 0, src: "10.0.0.5", dst: "10.0.0.1", proto: "DNS", dport: 53, len: 80 },
      ...[21, 22, 23, 25, 80, 110, 443, 3389].map((p, k) => ({
        t: 1 + k * 0.01,
        src: "10.0.0.99",
        dst: "10.0.0.10",
        proto: "TCP",
        dport: p,
        flags: "S",
        len: 60,
      })),
      { t: 2, src: "10.0.0.5", dst: "10.0.0.10", proto: "TCP", dport: 80, flags: "S", len: 60 },
      { t: 2.01, src: "10.0.0.10", dst: "10.0.0.5", proto: "TCP", sport: 80, flags: "SA", len: 60 },
      {
        t: 2.02,
        src: "10.0.0.5",
        dst: "10.0.0.10",
        proto: "TCP",
        dport: 80,
        flags: "A",
        len: 1400,
      },
    ]),
    f("scanThreshold", "number", 6, "distinct ports to flag a scan"),
  ],
  run(i) {
    const P = i.packets,
      proto = {},
      talk = {},
      conv = {},
      syn = {};
    P.forEach((p, k) => {
      need(p.src && p.dst && p.proto, `packet ${k + 1}: src, dst, proto required`);
      proto[p.proto] = (proto[p.proto] || 0) + 1;
      talk[p.src] = (talk[p.src] || 0) + (p.len || 0);
      const key = [p.src, p.dst].sort().join(" ↔ ");
      conv[key] ||= { packets: 0, bytes: 0 };
      conv[key].packets++;
      conv[key].bytes += p.len || 0;
      if (p.proto === "TCP" && p.flags === "S") {
        syn[p.src] ||= { ports: new Set(), targets: new Set(), n: 0, pk: [] };
        syn[p.src].ports.add(p.dport);
        syn[p.src].targets.add(p.dst);
        syn[p.src].n++;
        syn[p.src].pk.push(k + 1);
      }
    });
    const synack = P.filter((p) => p.flags === "SA").length,
      findings = [];
    for (const [s, v] of Object.entries(syn)) {
      if (v.ports.size >= i.scanThreshold)
        findings.push({
          type: "PORT_SCAN",
          src: s,
          distinctPorts: v.ports.size,
          targets: [...v.targets],
          packets: v.pk,
          note: "Many SYNs to different ports with no completed handshake",
        });
      else if (v.n >= 50 && synack / v.n < 0.1)
        findings.push({ type: "SYN_FLOOD", src: s, syns: v.n });
    }
    return {
      totalPackets: P.length,
      totalBytes: sum(P.map((p) => p.len || 0)),
      protocols: proto,
      topTalkers: Object.entries(talk)
        .sort((a, b) => b[1] - a[1])
        .map(([host, bytes]) => ({ host, bytes })),
      conversations: Object.entries(conv).map(([k, v]) => ({ pair: k, ...v })),
      findings,
      durationSec: round(Math.max(...P.map((p) => p.t)) - Math.min(...P.map((p) => p.t)), 3),
    };
  },
});
