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
  id: "IPL-011",
  lab: "IPLAB",
  title: "DNS zone & name-resolution simulator",
  summary:
    "Validates a zone (CNAME conflicts, dangling targets, MX→CNAME) and resolves queries with CNAME chasing, wildcards, NXDOMAIN vs NODATA and loop detection.",
  fields: [
    f("origin", "text", "school.ac.ke"),
    f("records", "json", [
      { name: "www", type: "CNAME", value: "web" },
      { name: "web", type: "A", value: "10.0.0.10" },
      { name: "@", type: "MX", value: "mail" },
      { name: "mail", type: "CNAME", value: "web" },
      { name: "a", type: "CNAME", value: "b" },
      { name: "b", type: "CNAME", value: "a" },
      { name: "*.lab", type: "A", value: "10.0.5.5" },
      { name: "ftp", type: "CNAME", value: "files" },
      { name: "ftp", type: "A", value: "10.0.0.11" },
    ]),
    f("queries", "json", [
      { name: "www.school.ac.ke", type: "A" },
      { name: "pc1.lab.school.ac.ke", type: "A" },
      { name: "a.school.ac.ke", type: "A" },
      { name: "web.school.ac.ke", type: "AAAA" },
      { name: "nope.school.ac.ke", type: "A" },
    ]),
  ],
  run(i) {
    const O = i.origin.toLowerCase(),
      fq = (n) => (n === "@" ? O : n.endsWith(".") ? n.slice(0, -1) : `${n}.${O}`).toLowerCase(),
      recs = i.records.map((r) => ({
        ...r,
        fq: fq(r.name),
        val: r.type === "CNAME" || r.type === "MX" || r.type === "NS" ? fq(r.value) : r.value,
      })),
      issues = [];
    const by = {};
    recs.forEach((r) => (by[r.fq] ||= []).push(r));
    for (const [n, rs] of Object.entries(by))
      if (rs.some((r) => r.type === "CNAME") && rs.length > 1)
        issues.push(
          `CNAME at ${n} cannot coexist with other records (${rs.map((r) => r.type).join(",")})`,
        );
    for (const r of recs) {
      if (
        r.type === "CNAME" &&
        !by[r.val] &&
        !recs.some((x) => x.fq.startsWith("*.") && r.val.endsWith(x.fq.slice(1)))
      )
        issues.push(`Dangling CNAME ${r.fq} → ${r.val}`);
      if (r.type === "MX" && by[r.val]?.some((x) => x.type === "CNAME"))
        issues.push(`MX target ${r.val} is a CNAME (not allowed, RFC 2181)`);
    }
    const find = (n) =>
      by[n] ||
      (() => {
        const parts = n.split(".");
        for (let k = 1; k < parts.length; k++) {
          const w = "*." + parts.slice(k).join(".");
          if (by[w]) return by[w];
        }
        return null;
      })();
    const answers = i.queries.map((q) => {
      let n = q.name.toLowerCase().replace(/\.$/, ""),
        chain = [n];
      if (!n.endsWith(O)) return { q, rcode: "REFUSED", note: "not authoritative for this zone" };
      for (let hop = 0; hop < 8; hop++) {
        const rs = find(n);
        if (!rs) return { q, rcode: "NXDOMAIN", chain };
        const hit = rs.filter((r) => r.type === q.type);
        if (hit.length) return { q, rcode: "NOERROR", answers: hit.map((r) => r.val), chain };
        const c = rs.find((r) => r.type === "CNAME");
        if (!c)
          return {
            q,
            rcode: "NOERROR",
            answers: [],
            note: "NODATA (name exists, no such type)",
            chain,
          };
        n = c.val;
        if (chain.includes(n))
          return { q, rcode: "SERVFAIL", note: "CNAME loop", chain: [...chain, n] };
        chain.push(n);
      }
      return { q, rcode: "SERVFAIL", note: "CNAME chain too long", chain };
    });
    return { zoneIssues: issues, answers };
  },
});
