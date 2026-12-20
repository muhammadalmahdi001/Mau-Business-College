import { defineService, ensure } from "../../core/service";
export default defineService<
  { text: string; terms: string[]; approvedBy?: string; mask?: string },
  { redacted: string; replacements: number; record: { approvedBy: string; termCount: number } }
>(
  {
    code: "POE-WORK-013",
    name: "Support employer-approved redaction",
    roles: ["attachment_supervisor", "employer_rep", "internal_assessor", "registrar"],
    covers: ["POE-WORK-012", "POE-SEC-028"],
  },
  ({ text, terms, approvedBy, mask = "[REDACTED]" }) => {
    ensure(!!approvedBy, "employer approval is required before redaction is applied");
    let n = 0;
    let out = text;
    for (const t of [...terms].sort((a, b) => b.length - a.length)) {
      if (!t.trim()) continue;
      const re = new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      out = out.replace(re, () => {
        n++;
        return mask;
      });
    }
    return {
      redacted: out,
      replacements: n,
      record: { approvedBy: approvedBy as string, termCount: terms.length },
    };
  },
);
