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
const BASE =
  "hostname BRANCH-R1\ninterface Gi0/0\n ip address 192.168.10.1 255.255.255.0\n no shutdown\ninterface Gi0/1\n ip address 10.0.0.1 255.255.255.252\n no shutdown\nip route 0.0.0.0 0.0.0.0 10.0.0.2\naccess-list 10 permit 192.168.10.0 0.0.0.255";
const FAULTS = [
  {
    id: "MASK",
    apply: (L) => {
      const k = L.findIndex((l) => /ip address 192\.168\.10\.1/.test(l));
      if (k < 0) return null;
      L[k] = " ip address 192.168.10.1 255.255.0.0";
      return { line: k + 1, desc: "Wrong subnet mask on LAN interface" };
    },
  },
  {
    id: "SHUTDOWN",
    apply: (L) => {
      const k = L.findIndex((l) => /no shutdown/.test(l));
      if (k < 0) return null;
      L[k] = " shutdown";
      return { line: k + 1, desc: "Interface administratively shut down" };
    },
  },
  {
    id: "NEXTHOP",
    apply: (L) => {
      const k = L.findIndex((l) => /^ip route/.test(l));
      if (k < 0) return null;
      L[k] = "ip route 0.0.0.0 0.0.0.0 10.0.0.3";
      return { line: k + 1, desc: "Default route next hop wrong (10.0.0.3, peer is .2)" };
    },
  },
  {
    id: "MISSING_ROUTE",
    apply: (L) => {
      const k = L.findIndex((l) => /^ip route/.test(l));
      if (k < 0) return null;
      const o = L.splice(k, 1);
      return { line: k + 1, desc: "Default route deleted" };
    },
  },
  {
    id: "ACL_WILDCARD",
    apply: (L) => {
      const k = L.findIndex((l) => /^access-list/.test(l));
      if (k < 0) return null;
      L[k] = "access-list 10 permit 192.168.10.0 255.255.255.0";
      return { line: k + 1, desc: "ACL uses subnet mask instead of wildcard mask" };
    },
  },
];
export default svc({
  id: "IPL-035",
  lab: "IPLAB",
  title: "Configuration-fault injection challenge",
  summary:
    "Deterministically injects seeded faults into a good config (reproducible per student), then grades the student's diagnosis. Answer key is trainer-only.",
  fields: [
    f("config", "area", BASE),
    f("seed", "text", "student1-task1"),
    f("difficulty", "number", 2, "faults to inject (1-4)"),
    f("answers", "json", [{ fault: "SHUTDOWN", line: 4 }]),
    f("revealKey", "number", 0, "trainer only"),
  ],
  run(i, ctx) {
    const n = Math.trunc(i.difficulty);
    need(n >= 1 && n <= 4, "difficulty 1-4");
    const r = rng(i.seed),
      L = String(i.config).split("\n"),
      pool = [...FAULTS].sort(() => r() - 0.5),
      key = [];
    for (const F of pool) {
      if (key.length >= n) break;
      const x = F.apply(L);
      if (x) key.push({ fault: F.id, ...x });
    }
    const answers = i.answers || [],
      hit = answers.filter((a) =>
        key.some((k) => k.fault === a.fault && Math.abs(k.line - a.line) <= 1),
      ),
      out = {
        faultyConfig: L.join("\n"),
        faultsInjected: key.length,
        score: key.length ? round((hit.length / key.length) * 100, 0) : 0,
        correctDiagnoses: hit.length,
        falsePositives: answers.length - hit.length,
        sealedKeyHash: sha(JSON.stringify(key)).slice(0, 20),
        hint:
          key.length > hit.length
            ? `${key.length - hit.length} fault(s) not yet found. Compare each interface and route against the design.`
            : "All faults found.",
      };
    if (i.revealKey) {
      if (!["trainer", "admin"].includes(ctx?.user?.role))
        throw new VErr("Only trainers can reveal the answer key", undefined, 403);
      out.answerKey = key;
    }
    return out;
  },
});
