import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
export default svc({
  id: "CYB-014",
  lab: "CYBLAB",
  title: "TLS certificate lifecycle review",
  summary:
    "Audits certificate inventory as of a date: expiry horizon, weak signature/key, hostname/SAN coverage, self-signed/untrusted issuer, and orders renewals by urgency.",
  fields: [
    f("asOf", "text", "2026-10-24"),
    f("trustedIssuers", "json", ["Lab Root CA", "Let's Encrypt R3"]),
    f("certs", "json", [
      {
        host: "lms.school.ac.ke",
        cn: "lms.school.ac.ke",
        san: ["lms.school.ac.ke"],
        issuer: "Let's Encrypt R3",
        notAfter: "2026-11-05",
        sig: "sha256WithRSA",
        keyBits: 2048,
      },
      {
        host: "portal.school.ac.ke",
        cn: "portal.school.ac.ke",
        san: [],
        issuer: "Lab Root CA",
        notAfter: "2026-09-30",
        sig: "sha1WithRSA",
        keyBits: 1024,
      },
      {
        host: "files.school.ac.ke",
        cn: "files.school.ac.ke",
        san: ["files.school.ac.ke"],
        issuer: "files.school.ac.ke",
        notAfter: "2027-10-01",
        sig: "sha256WithRSA",
        keyBits: 2048,
      },
    ]),
  ],
  run(i) {
    const now = Date.parse(i.asOf);
    need(!isNaN(now), "asOf must be a date");
    const rows = i.certs.map((c) => {
      const days = Math.floor((Date.parse(c.notAfter) - now) / 864e5),
        F = [];
      if (days < 0) F.push({ sev: "critical", msg: `Expired ${-days} days ago` });
      else if (days <= 14) F.push({ sev: "high", msg: `Expires in ${days} days` });
      else if (days <= 30)
        F.push({ sev: "medium", msg: `Expires in ${days} days: schedule renewal` });
      if (/sha1|md5/i.test(c.sig)) F.push({ sev: "high", msg: "Weak signature algorithm" });
      if (c.keyBits < 2048) F.push({ sev: "high", msg: `RSA key ${c.keyBits} bits < 2048` });
      if (!(c.san || []).length)
        F.push({ sev: "medium", msg: "No SAN: modern browsers ignore CN" });
      else if (!c.san.includes(c.host)) F.push({ sev: "high", msg: "Hostname not in SAN" });
      if (c.issuer === c.cn) F.push({ sev: "high", msg: "Self-signed: clients will not trust it" });
      else if (!i.trustedIssuers.includes(c.issuer))
        F.push({ sev: "high", msg: `Issuer "${c.issuer}" is not trusted` });
      return {
        host: c.host,
        daysLeft: days,
        findings: F,
        worst: F.length
          ? ["critical", "high", "medium"].find((s) => F.some((x) => x.sev === s))
          : "ok",
      };
    });
    const o = { critical: 0, high: 1, medium: 2, ok: 3 };
    return {
      certificates: rows.sort((a, b) => o[a.worst] - o[b.worst] || a.daysLeft - b.daysLeft),
      renewalOrder: rows.filter((r) => r.worst !== "ok").map((r) => r.host),
    };
  },
});
