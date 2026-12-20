import { defineService, ensure } from "../../core/service";
export interface ExportTemplate {
  id: string;
  name: string;
  format: "zip" | "pdf" | "json";
  include: Array<
    | "evidence_files"
    | "evidence_index"
    | "decisions"
    | "feedback"
    | "audit_extract"
    | "manifest"
    | "authenticity_statement"
  >;
  redact: Array<"learner_contact" | "assessor_names" | "internal_comments">;
  maxTotalMb: number;
  watermark?: string;
  recipientKind: "external_verifier" | "learner" | "regulator" | "employer";
}
const NEEDS: Record<
  ExportTemplate["recipientKind"],
  { must: ExportTemplate["include"]; mustRedact: ExportTemplate["redact"] }
> = {
  external_verifier: {
    must: ["manifest", "decisions", "evidence_index"],
    mustRedact: ["internal_comments"],
  },
  learner: { must: ["manifest"], mustRedact: ["internal_comments"] },
  regulator: { must: ["manifest", "decisions", "authenticity_statement"], mustRedact: [] },
  employer: {
    must: ["manifest"],
    mustRedact: ["learner_contact", "internal_comments", "assessor_names"],
  },
};
/** Export templates are validated against what the recipient is allowed to receive: an employer export must hide contacts and internal comments; every export needs a manifest so recipients can check integrity. */
export default defineService<
  { template: ExportTemplate },
  { valid: boolean; problems: string[]; estimatedParts: string[] }
>(
  {
    code: "POE-ADM-011",
    name: "Configure portfolio export templates",
    roles: ["institution_admin", "programme_coordinator", "qa_officer"],
  },
  ({ template: t }) => {
    ensure(t.maxTotalMb > 0 && t.maxTotalMb <= 2048, "size limit must be 1-2048 MB");
    const p: string[] = [];
    const n = NEEDS[t.recipientKind];
    for (const m of n.must)
      if (!t.include.includes(m)) p.push(`${t.recipientKind} exports must include ${m}`);
    for (const r of n.mustRedact)
      if (!t.redact.includes(r)) p.push(`${t.recipientKind} exports must redact ${r}`);
    if (t.format === "json" && t.include.includes("evidence_files"))
      p.push("JSON cannot carry evidence files; use zip");
    if (t.format === "pdf" && t.include.includes("evidence_files"))
      p.push("PDF cannot carry original evidence files; use zip");
    if (new Set(t.include).size !== t.include.length) p.push("duplicate include entries");
    if (t.watermark && t.watermark.length > 80) p.push("watermark text is too long");
    return { valid: !p.length, problems: p, estimatedParts: t.include };
  },
);
