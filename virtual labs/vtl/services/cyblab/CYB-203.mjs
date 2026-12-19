import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const hostOk = (h, san) =>
  san.some((s) => {
    s = s.toLowerCase();
    h = h.toLowerCase();
    if (s.startsWith("*."))
      return (
        h.endsWith(s.slice(1)) &&
        h.slice(0, -s.length + 1).length > 0 &&
        !h.slice(0, -s.length + 1).includes(".")
      );
    return s === h;
  });
export default svc({
  id: "CYB-203",
  lab: "CYBLAB",
  title:
    "Certificate chain validator: linkage, validity, CA rules, hostname, weak algorithms & revocation",
  summary:
    "Validates a presented certificate chain the way a client does: issuer/subject linkage up to a trusted root, validity window at the chosen date, basicConstraints CA flag and path-length limits, keyUsage, hostname match (including single-label wildcards), weak signature algorithms and key sizes and revocation, and lists every failure with its cause.",
  fields: [
    f("hostname", "text", "portal.college.example"),
    f("at", "text", "2026-10-29"),
    f("trustedRoots", "json", ["Example Root CA"]),
    f("chain", "json", [
      {
        subject: "portal.college.example",
        issuer: "Example Issuing CA",
        notBefore: "2026-01-01",
        notAfter: "2027-01-01",
        isCA: false,
        keyUsage: ["digitalSignature"],
        san: ["portal.college.example", "*.lab.college.example"],
        sigAlg: "sha256WithRSA",
        keyBits: 2048,
      },
      {
        subject: "Example Issuing CA",
        issuer: "Example Root CA",
        notBefore: "2020-01-01",
        notAfter: "2026-06-30",
        isCA: true,
        pathLen: 0,
        keyUsage: ["keyCertSign", "cRLSign"],
        sigAlg: "sha1WithRSA",
        keyBits: 2048,
      },
      {
        subject: "Example Root CA",
        issuer: "Example Root CA",
        notBefore: "2015-01-01",
        notAfter: "2035-01-01",
        isCA: true,
        keyUsage: ["keyCertSign"],
        sigAlg: "sha256WithRSA",
        keyBits: 4096,
      },
    ]),
    f("revoked", "json", []),
  ],
  run(i) {
    const C = i.chain,
      at = new Date(i.at + "T00:00:00Z");
    need(Array.isArray(C) && C.length >= 1 && !isNaN(at), "chain[] and a valid date required");
    const errs = [],
      warns = [];
    C.forEach((c, k) => {
      const lbl = `#${k} ${c.subject}`;
      if (at < new Date(c.notBefore)) errs.push(`${lbl}: not yet valid (starts ${c.notBefore})`);
      if (at > new Date(c.notAfter)) errs.push(`${lbl}: EXPIRED on ${c.notAfter}`);
      else if ((new Date(c.notAfter) - at) / 864e5 < 30)
        warns.push(`${lbl}: expires in under 30 days`);
      if (/md5|sha1/i.test(c.sigAlg || ""))
        errs.push(`${lbl}: weak signature algorithm ${c.sigAlg}`);
      if (/rsa/i.test(c.sigAlg || "") && c.keyBits < 2048)
        errs.push(`${lbl}: RSA key of ${c.keyBits} bits is below 2048`);
      if (k > 0 || (C.length === 1 && c.isCA)) {
        if (k > 0 && !c.isCA)
          errs.push(`${lbl}: issuing certificate is not a CA (basicConstraints CA:false)`);
        if (k > 0 && !(c.keyUsage || []).includes("keyCertSign"))
          errs.push(`${lbl}: keyUsage lacks keyCertSign`);
      }
      if (k > 0 && c.pathLen !== undefined && k - 1 > c.pathLen)
        errs.push(
          `${lbl}: pathLenConstraint ${c.pathLen} exceeded (${k - 1} intermediate(s) below it)`,
        );
      if (k + 1 < C.length && c.issuer !== C[k + 1].subject)
        errs.push(
          `${lbl}: issuer "${c.issuer}" does not match next certificate subject "${C[k + 1].subject}" (broken chain)`,
        );
    });
    const top = C.at(-1),
      anchored = i.trustedRoots.includes(top.subject) && top.issuer === top.subject;
    if (!anchored)
      errs.push(
        i.trustedRoots.includes(top.issuer)
          ? ""
          : `chain does not end at a trusted root (last: "${top.subject}", issued by "${top.issuer}")`,
      );
    const leaf = C[0];
    if (!hostOk(i.hostname, leaf.san || []))
      errs.push(
        `hostname "${i.hostname}" is not covered by the leaf SAN list [${(leaf.san || []).join(", ")}] (CN is ignored by modern clients)`,
      );
    for (const c of C)
      if ((i.revoked || []).includes(c.subject)) errs.push(`${c.subject}: REVOKED`);
    const e = errs.filter(Boolean);
    return {
      verdict: e.length ? "REJECT" : "ACCEPT",
      failures: e,
      warnings: warns,
      chainLength: C.length,
      anchoredToTrustedRoot: anchored,
      hostnameMatches: hostOk(i.hostname, leaf.san || []),
      validityDaysRemainingLeaf: Math.round((new Date(leaf.notAfter) - at) / 864e5),
      note: "Clients must fail closed: a single failure rejects the connection. Wildcards match exactly one label (*.lab.x matches a.lab.x, not a.b.lab.x).",
    };
  },
});
