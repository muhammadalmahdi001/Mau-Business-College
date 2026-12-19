import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
export default svc({
  id: "CYB-015",
  lab: "CYBLAB",
  title: "Firewall rule-base review (least privilege)",
  summary:
    "Reviews a rule set for any-any permits, internet-exposed admin ports, shadowed/redundant rules, stale (zero-hit) rules and a missing default deny; outputs a hardened replacement proposal.",
  fields: [
    f("rules", "json", [
      {
        id: 1,
        action: "permit",
        src: "any",
        dst: "DMZ-WEB",
        port: "443",
        proto: "tcp",
        hits: 90210,
      },
      { id: 2, action: "permit", src: "any", dst: "SRV-DB", port: "3389", proto: "tcp", hits: 311 },
      { id: 3, action: "permit", src: "any", dst: "any", port: "any", proto: "any", hits: 55 },
      {
        id: 4,
        action: "permit",
        src: "STAFF-LAN",
        dst: "DMZ-WEB",
        port: "443",
        proto: "tcp",
        hits: 0,
      },
      { id: 5, action: "permit", src: "any", dst: "SRV-DB", port: "22", proto: "tcp", hits: 0 },
    ]),
  ],
  run(i) {
    const ADMIN = {
        22: "SSH",
        23: "Telnet",
        3389: "RDP",
        445: "SMB",
        1433: "MSSQL",
        3306: "MySQL",
        5900: "VNC",
      },
      F = [];
    const cov = (a, b) => a === "any" || a === b;
    i.rules.forEach((r, k) => {
      const add = (sev, msg) => F.push({ rule: r.id, sev, msg });
      if (r.action === "permit" && r.src === "any" && r.dst === "any" && r.port === "any")
        add("critical", "any-any-any permit nullifies the policy");
      if (r.action === "permit" && r.src === "any" && ADMIN[r.port])
        add(
          "high",
          `${ADMIN[r.port]} (${r.port}) exposed to any source: restrict to a management network/VPN`,
        );
      for (let j = 0; j < k; j++) {
        const e = i.rules[j];
        if (
          cov(e.src, r.src) &&
          cov(e.dst, r.dst) &&
          cov(e.port, r.port) &&
          cov(e.proto, r.proto)
        ) {
          add("medium", `shadowed/redundant: already matched by rule ${e.id}`);
          break;
        }
      }
      if (r.hits === 0) add("low", "zero hits: candidate for removal after owner confirmation");
    });
    const last = i.rules.at(-1),
      hasDeny = last && last.action === "deny" && last.src === "any" && last.dst === "any";
    if (!hasDeny)
      F.push({ rule: "END", sev: "high", msg: "No explicit final deny-all with logging" });
    const w = { critical: 10, high: 5, medium: 2, low: 1 },
      score = sum(F.map((x) => w[x.sev]));
    return {
      findings: F,
      riskScore: score,
      grade: score >= 20 ? "F" : score >= 10 ? "D" : score >= 5 ? "C" : score > 0 ? "B" : "A",
      proposal: [
        ...i.rules
          .filter(
            (r) =>
              !(r.action === "permit" && r.src === "any" && r.dst === "any") &&
              !(r.action === "permit" && r.src === "any" && ADMIN[r.port]) &&
              !(r.action !== "permit" && r.src === "any" && r.dst === "any") &&
              r.hits !== 0,
          )
          .map(
            (r) =>
              `${r.action === "permit" ? "permit" : "deny"} ${r.proto} ${r.src} → ${r.dst}:${r.port}`,
          ),
        "deny any any log",
      ],
    };
  },
});
