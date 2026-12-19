import { svc, f } from "../../core/define.mjs";
import { need, n2ip } from "../../core/util.mjs";
import { parseAddr, parsePort, boxOf, analyse, evaluate } from "../../core/lib/aclbox.mjs";
// ACL builder + EXACT analyser. Every rule is a 4-D box (src x dst x protocol x dst-port); shadowing, redundancy and conflicts are
// decided by box subtraction against the UNION of all earlier rules (core/lib/aclbox.mjs), not by comparing rule pairs.
const wc = (c) =>
  c.len === 0
    ? "any"
    : c.len === 32
      ? `host ${n2ip(c.net)}`
      : `${n2ip(c.net)} ${n2ip(~c.mask >>> 0)}`;
const portText = (p) => (!p ? "" : p[0] === p[1] ? ` eq ${p[0]}` : ` range ${p[0]} ${p[1]}`);
export default svc({
  id: "IPL-104",
  lab: "IPLAB",
  title: "ACL generator with shadow / redundancy / conflict analysis",
  summary:
    "Turns policy rules into extended-ACL lines with wildcard masks (single ports and port ranges) and analyses the ordering EXACTLY: a rule is reported as shadowed when everything it matches is already decided by the union of the earlier rules (even when no single earlier rule covers it), with the rules responsible, a witness packet for every rule that is still live, redundancy that later rules make unnecessary, order-sensitive overlaps, and a first-match packet tester.",
  fields: [
    f("name", "text", "BRANCH-IN"),
    f("rules", "json", [
      { action: "permit", proto: "tcp", src: "10.1.10.0/24", dst: "10.2.0.10/32", port: 443 },
      { action: "deny", proto: "ip", src: "10.1.0.0/16", dst: "any" },
      { action: "permit", proto: "tcp", src: "10.1.10.0/24", dst: "10.2.0.10/32", port: 80 },
      { action: "permit", proto: "udp", src: "10.1.10.5/32", dst: "10.2.0.53/32", port: 53 },
      { action: "permit", proto: "tcp", src: "10.1.10.0/24", dst: "10.2.0.10/32", port: 443 },
    ]),
    f(
      "packets",
      "json",
      [
        { proto: "tcp", src: "10.1.10.7", dst: "10.2.0.10", port: 443 },
        { proto: "tcp", src: "10.1.10.7", dst: "10.2.0.10", port: 80 },
        { proto: "udp", src: "10.1.10.5", dst: "10.2.0.53", port: 53 },
        { proto: "icmp", src: "192.168.1.1", dst: "10.2.0.10" },
      ],
      "packets to test (first match decides)",
    ),
  ],
  run(i) {
    need(Array.isArray(i.rules) && i.rules.length, "rules must be a non-empty array");
    need(i.rules.length <= 300, "at most 300 rules");
    need(/^[A-Za-z0-9_.-]{1,40}$/.test(String(i.name)), "ACL name: 1-40 letters, digits, . _ -");
    const R = i.rules.map((r, k) => {
      need(r && typeof r === "object", `rule ${k + 1}: must be an object`);
      need(["permit", "deny"].includes(r.action), `rule ${k + 1}: action must be permit or deny`);
      need(
        ["ip", "tcp", "udp", "icmp"].includes(r.proto),
        `rule ${k + 1}: proto must be ip|tcp|udp|icmp`,
      );
      const hasPort = !(r.port === undefined || r.port === null || r.port === "");
      need(
        !hasPort || ["tcp", "udp"].includes(r.proto),
        `rule ${k + 1}: port only valid for tcp/udp, 1-65535`,
      );
      let port;
      try {
        port = parsePort(r.port);
      } catch (e) {
        throw Object.assign(e, { message: `rule ${k + 1}: ${e.message}` });
      }
      const S = parseAddr(r.src),
        D = parseAddr(r.dst);
      return {
        action: r.action,
        proto: r.proto,
        n: k + 1,
        S,
        D,
        port,
        box: boxOf(S, D, r.proto, port),
      };
    });
    const cfg = [`ip access-list extended ${i.name}`];
    R.forEach((r) =>
      cfg.push(` ${r.n * 10} ${r.action} ${r.proto} ${wc(r.S)} ${wc(r.D)}${portText(r.port)}`),
    );
    const { findings, correlations, detail } = analyse(R);
    const evaluation = (Array.isArray(i.packets) ? i.packets : []).slice(0, 200).map((p) => {
      const v = evaluate(R, p);
      return {
        packet: p,
        verdict: v.action,
        matchedRule: v.rule,
        by: v.rule ? "rule " + v.rule : "implicit deny ip any any",
      };
    });
    const hard = findings.some((x) => x.type === "SHADOWED-CONFLICT");
    return {
      config: cfg.join("\n") + "\n (implicit deny ip any any at the end)",
      ruleCount: R.length,
      findings,
      correlations,
      rules: detail,
      evaluation,
      clean: findings.length === 0,
      verdict: hard
        ? "FAIL: unreachable rules change intent"
        : findings.length
          ? "WARN: redundant rules to remove"
          : correlations.length
            ? "PASS (order-sensitive overlaps listed)"
            : "PASS",
      note: "Exact: coverage by the union of all earlier rules is computed by box subtraction over source, destination, protocol and destination port. Not modelled: source ports, TCP flags/established, ICMP types, time ranges and object groups (state these rules separately).",
    };
  },
});
