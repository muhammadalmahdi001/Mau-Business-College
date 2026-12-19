import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
const AV = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 },
  AC = { L: 0.77, H: 0.44 },
  UI = { N: 0.85, R: 0.62 },
  CIA = { H: 0.56, L: 0.22, N: 0 },
  ru = (x) => {
    const r = Math.round(x * 100000);
    return r % 10000 === 0 ? r / 100000 : (Math.floor(r / 10000) + 1) / 10;
  };
export const cvss = (vec) => {
  const m = Object.fromEntries(
      String(vec)
        .replace(/^CVSS:3\.[01]\//, "")
        .split("/")
        .map((p) => p.split(":")),
    ),
    S = m.S;
  need(
    AV[m.AV] !== undefined &&
      AC[m.AC] &&
      UI[m.UI] &&
      CIA[m.C] !== undefined &&
      CIA[m.I] !== undefined &&
      CIA[m.A] !== undefined &&
      (S === "U" || S === "C") &&
      ["N", "L", "H"].includes(m.PR),
    `Invalid CVSS vector: ${vec}`,
  );
  const pr = { N: 0.85, L: S === "C" ? 0.68 : 0.62, H: S === "C" ? 0.5 : 0.27 }[m.PR],
    iss = 1 - (1 - CIA[m.C]) * (1 - CIA[m.I]) * (1 - CIA[m.A]),
    imp = S === "U" ? 6.42 * iss : 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15,
    ex = 8.22 * AV[m.AV] * AC[m.AC] * pr * UI[m.UI];
  const score =
    imp <= 0 ? 0 : S === "U" ? ru(Math.min(imp + ex, 10)) : ru(Math.min(1.08 * (imp + ex), 10));
  return {
    score,
    severity:
      score === 0
        ? "None"
        : score < 4
          ? "Low"
          : score < 7
            ? "Medium"
            : score < 9
              ? "High"
              : "Critical",
    impact: round(imp, 1),
    exploitability: round(ex, 1),
  };
};
export default svc({
  id: "CYB-017",
  lab: "CYBLAB",
  title: "Vulnerability scoring & prioritisation (CVSS v3.1)",
  summary:
    "Computes CVSS v3.1 base scores from vectors for a synthetic findings set, then ranks remediation using exploit status, asset criticality and exposure with SLA due dates.",
  fields: [
    f("findings", "json", [
      {
        id: "F1",
        title: "Outdated web framework RCE",
        vector: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
        asset: "public web server",
        criticality: 5,
        internet: true,
        exploitedInWild: true,
      },
      {
        id: "F2",
        title: "Stored XSS in admin page",
        vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:R/S:C/C:L/I:L/A:N",
        asset: "LMS",
        criticality: 4,
        internet: true,
      },
      {
        id: "F3",
        title: "Local privilege escalation",
        vector: "CVSS:3.1/AV:L/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:H",
        asset: "lab PC",
        criticality: 2,
        internet: false,
      },
    ]),
  ],
  run(i) {
    const rows = i.findings
      .map((x) => {
        const c = cvss(x.vector);
        const pr =
            c.score *
            (x.exploitedInWild ? 1.5 : 1) *
            (0.6 + x.criticality * 0.1) *
            (x.internet ? 1.2 : 1),
          tier = x.exploitedInWild ? "P1" : pr >= 9 ? "P1" : pr >= 6 ? "P2" : pr >= 3 ? "P3" : "P4";
        return {
          id: x.id,
          title: x.title,
          asset: x.asset,
          ...c,
          priorityScore: round(pr, 1),
          priority: tier,
          remediationSla: { P1: "48 hours", P2: "7 days", P3: "30 days", P4: "90 days" }[tier],
        };
      })
      .sort((a, b) => b.priorityScore - a.priorityScore);
    return {
      ranked: rows,
      note: "Scores computed from the CVSS v3.1 specification equations; priority adds local context (exploitation, criticality, exposure).",
    };
  },
});
