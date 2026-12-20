import { defineService } from "../../core/service";

export interface PiiFinding {
  kind: "email" | "phone" | "kra_pin" | "national_id" | "bank_account" | "amount";
  count: number;
}
export interface PiiScanOutput {
  masked: string;
  findings: PiiFinding[];
  containsThirdPartyData: boolean;
}

const PATTERNS: Array<{ kind: PiiFinding["kind"]; re: RegExp; mask: (m: string) => string }> = [
  {
    kind: "email",
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    mask: (m) => m[0] + "***@" + m.split("@")[1],
  },
  {
    kind: "phone",
    re: /(?:\+254|\b0)[17]\d{8}\b/g,
    mask: (m) => m.slice(0, 4) + "•••••" + m.slice(-2),
  },
  { kind: "kra_pin", re: /\b[AP]\d{9}[A-Z]\b/g, mask: (m) => m[0] + "•••••••••" + m.slice(-1) },
  {
    kind: "national_id",
    re: /\b(?:ID|National ID|ID No\.?|ID number)[:\s#]*\d{7,8}\b/gi,
    mask: (m) => m.replace(/\d{7,8}$/, (d) => "••••" + d.slice(-3)),
  },
  {
    kind: "bank_account",
    re: /\b(?:A\/C|account(?: no\.?| number)?)[:\s#]*\d{8,16}\b/gi,
    mask: (m) => m.replace(/\d{8,16}$/, (d) => "•".repeat(d.length - 4) + d.slice(-4)),
  },
  { kind: "amount", re: /\b(?:KES|KSh|Ksh)\.?\s?\d[\d,]*(?:\.\d{2})?\b/g, mask: () => "KES ••••" },
];

/** Finds and masks employer or third-party personal and commercial details (emails, phones, KRA PINs, ID and account numbers, amounts) in free text. */
export default defineService<{ text: string; maskAmounts?: boolean }, PiiScanOutput>(
  {
    code: "POE-SEC-031",
    name: "Protect sensitive employer and third-party information",
    roles: [
      "internal_assessor",
      "internal_verifier",
      "qa_officer",
      "programme_coordinator",
      "attachment_supervisor",
      "student",
      "trainer",
    ],
  },
  ({ text, maskAmounts = true }) => {
    let masked = text;
    const findings: PiiFinding[] = [];
    for (const p of PATTERNS) {
      if (p.kind === "amount" && !maskAmounts) continue;
      let n = 0;
      masked = masked.replace(p.re, (m) => {
        n++;
        return p.mask(m);
      });
      if (n) findings.push({ kind: p.kind, count: n });
    }
    return { masked, findings, containsThirdPartyData: findings.some((f) => f.kind !== "amount") };
  },
);
