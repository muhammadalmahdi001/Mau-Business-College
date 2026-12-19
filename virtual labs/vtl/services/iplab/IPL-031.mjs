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
const RULES = [
  {
    cause: "Local NIC / cable / switch port fault",
    when: (t) => t.pingLoopback && !t.pingGateway && t.linkLight === false,
    next: "Check the patch cable and switch port LED; run IPL-025 wire map.",
    w: 5,
  },
  {
    cause: "Wrong IP/mask/gateway on host (or VLAN mismatch)",
    when: (t) => t.pingLoopback && !t.pingGateway && t.linkLight !== false,
    next: "Compare host IP/mask with the gateway subnet (IPL-002) and check the access-port VLAN (IPL-005).",
    w: 4,
  },
  {
    cause: "Default gateway/router upstream fault or missing route",
    when: (t) => t.pingGateway && !t.pingExternalIp,
    next: "Traceroute (IPL-026); verify default route and WAN link.",
    w: 4,
  },
  {
    cause: "DNS failure",
    when: (t) => t.pingExternalIp && !t.dnsResolves,
    next: "Query another resolver; check DHCP-supplied DNS (IPL-010) and zone data (IPL-011).",
    w: 5,
  },
  {
    cause: "Application/server or firewall block",
    when: (t) => t.pingExternalIp && t.dnsResolves && !t.serviceReachable,
    next: "Test the port directly; review ACL/firewall (IPL-013).",
    w: 4,
  },
  {
    cause: "Duplicate IP address conflict",
    when: (t) => t.intermittent && t.ipConflictWarning,
    next: "Check ARP table for two MACs claiming the IP; fix DHCP exclusions.",
    w: 5,
  },
  {
    cause: "Congestion / duplex mismatch",
    when: (t) => t.intermittent && !t.ipConflictWarning && t.highLatency,
    next: "Check interface errors/collisions and duplex; measure with IPL-029.",
    w: 3,
  },
  {
    cause: "Local TCP/IP stack problem",
    when: (t) => !t.pingLoopback,
    next: "Reset the TCP/IP stack / reinstall NIC driver.",
    w: 5,
  },
];
export default svc({
  id: "IPL-031",
  lab: "IPLAB",
  title: "Network incident diagnosis workflow",
  summary:
    "Rule-based layered troubleshooting: converts test results into ranked probable causes and the next test to run, then scores the student's own conclusion.",
  fields: [
    f("tests", "json", {
      pingLoopback: true,
      linkLight: true,
      pingGateway: true,
      pingExternalIp: true,
      dnsResolves: false,
      serviceReachable: false,
      intermittent: false,
      highLatency: false,
      ipConflictWarning: false,
    }),
    f("studentCause", "text", "Gateway failure"),
  ],
  run(i) {
    const hits = RULES.filter((r) => r.when(i.tests)).sort((a, b) => b.w - a.w),
      top = hits[0];
    const cl = (s) => String(s).toLowerCase();
    const match =
      top &&
      cl(i.studentCause)
        .split(/\W+/)
        .filter(
          (x) =>
            x.length >= 3 &&
            ![
              "failure",
              "fault",
              "problem",
              "issue",
              "error",
              "broken",
              "down",
              "the",
              "and",
              "for",
              "not",
              "with",
              "bad",
            ].includes(x),
        )
        .some((w) => cl(top.cause).includes(w));
    return {
      rankedCauses: hits.map((h) => ({ cause: h.cause, confidence: h.w, nextStep: h.next })),
      mostLikely: top?.cause || "Insufficient evidence: run more tests",
      studentConclusion: i.studentCause,
      studentMatchesMostLikely: !!match,
      feedback: match
        ? "Your conclusion is consistent with the evidence."
        : `The test pattern points to "${top?.cause}". Re-read which layer first fails.`,
      osiPrinciple: "Work bottom-up: physical → link → IP → DNS → application",
    };
  },
});
